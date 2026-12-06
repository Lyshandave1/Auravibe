import {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
  ReactNode,
  RefObject,
} from "react";
import { api, resolveUrl } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { useUI } from "@/context/UIContext";
import { toast } from "sonner";
import { Song } from "@/types";
import { prefetchLyricsForSong } from "@/components/Lyrics";

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
    webkitAudioContext?: typeof AudioContext;
  }
}

export interface PlayerContextType {
  audioRef: RefObject<HTMLAudioElement | null>;
  queue: Song[];
  currentIndex: number;
  currentSong: Song | null;
  isPlaying: boolean;
  progress: number;
  duration: number;
  actualDuration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: "off" | "all" | "one";
  loading: boolean;
  error: boolean;
  needsPlaybackTap: boolean;
  playSong: (song: Song, list?: Song[] | null, index?: number | null) => void;
  playCollection: (list: Song[], startIndex?: number, doShuffle?: boolean) => void;
  playIndex: (index: number) => void;
  togglePlay: () => void;
  next: (auto?: boolean) => void;
  prev: () => void;
  playNext: (song: Song) => void;
  seek: (seconds: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  toggleRepeat: () => void;
  addToQueue: (song: Song, silent?: boolean) => void;
  removeFromQueue: (index: number) => void;
  clearQueue: () => void;
  reorderQueue: (from: number, to: number) => void;
  retryPlayback?: () => Promise<void>;
  engine?: "yt" | "audio";
  getPreciseTime?: () => number;
  setAutoplay?: (v: boolean) => void;
  setCrossfade?: (v: boolean) => void;
  setAudioQuality?: (q: string) => void;
}

const PlayerContext = createContext<PlayerContextType | null>(null);

export const usePlayer = (): PlayerContextType => {
  const context = useContext(PlayerContext);
  if (!context) {
    throw new Error("usePlayer must be used within a PlayerProvider");
  }
  return context;
};

// HTML audio is routed through a high-loudness Web Audio API Studio Mastering DSP chain:
// Sub-26Hz High-Pass -> 75Hz Deep Bass Punch (+2.4 dB) -> 3.1kHz Vocal Presence (+2.2 dB) -> 11kHz Studio Air (+2.2 dB)
// -> Transparent Mastering Glue Compressor (-6.0 dB, 2.2:1) -> +3.15x (+10.0 dB) Clean Loudness Gain Stage
// -> -0.2 dBFS True-Peak Brickwall Safety Limiter (maximum clean loudness, zero clipping/distortion).
const DIRECT_AUDIO_BOOST = 3.15;
const YOUTUBE_RESOLVER_VERSION = 11;
const STREAM_ENGINE_VERSION = "2";
const DIRECT_TRACK_SOURCES = new Set(["upload", "audius", "jamendo", "navidrome"]);

const prefersDirectAudio = (song: Song | null): boolean =>
  Boolean(
    song?.audioUrl &&
    song.source !== "itunes" &&
    (song.playbackMode === "direct" || (song.source && DIRECT_TRACK_SOURCES.has(song.source)))
  );

export const getPlayableTrackSource = (song: Song | null): "audio" | "yt" | null => {
  if (!song) return null;
  if (song.source === "upload" && typeof song.audioUrl === "string" && song.audioUrl.trim()) {
    return "audio";
  }
  if (
    song.title ||
    song.artist ||
    (Array.isArray((song as any)._ytIds) && (song as any)._ytIds.length)
  ) {
    return "yt";
  }
  if (typeof song.audioUrl === "string" && song.audioUrl.trim()) return "audio";
  return null;
};

const load = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v === null ? d : JSON.parse(v);
  } catch {
    return d;
  }
};

const save = <T,>(k: string, v: T): void => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* noop */
  }
};

export function PlayerProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { promptSignIn } = useUI();
  const { addHistoryEntry, settings } = useData();

  const audioRef = useRef<HTMLAudioElement | null>(null);
  if (!audioRef.current && typeof Audio !== "undefined") {
    const el = new Audio();
    el.crossOrigin = "anonymous";
    el.preload = "auto";
    audioRef.current = el;
  }
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioSourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const audioHighpassRef = useRef<BiquadFilterNode | null>(null);
  const audioBassShelfRef = useRef<BiquadFilterNode | null>(null);
  const audioPresenceRef = useRef<BiquadFilterNode | null>(null);
  const audioAirShelfRef = useRef<BiquadFilterNode | null>(null);
  const audioGlueCompressorRef = useRef<DynamicsCompressorNode | null>(null);
  const audioGainNodeRef = useRef<GainNode | null>(null);
  const audioCompressorRef = useRef<DynamicsCompressorNode | null>(null);
  const audioBoostActiveRef = useRef(false);
  const masterStreamActiveVideoIdRef = useRef<string | null>(null);
  const masterStreamFailedIdsRef = useRef<Set<string>>(new Set());
  const startYtIframePlaybackRef = useRef<
    ((song: Song, ids: string[], startSec: number, allowAudioFallback?: boolean) => void) | null
  >(null);
  const playViaMasterStreamRef = useRef<
    ((song: Song, videoId: string, allIds: string[], startSeconds?: number, allowAudioFallback?: boolean) => void) | null
  >(null);
  const ytRef = useRef<any>(null);
  const ytReadyRef = useRef(false);
  const engineRef = useRef<"yt" | "audio">("yt");
  const candidatesRef = useRef<{ ids: string[]; idx: number }>({ ids: [], idx: 0 });
  const ytAllowsAudioFallbackRef = useRef(true);
  const pendingRef = useRef<any>(null);
  const inFlightYtRef = useRef<Map<string, Promise<string[]>>>(new Map());
  const prewarmedVideoIdsRef = useRef<Set<string>>(new Set());
  const attemptedYtResolveIdsRef = useRef<Set<string>>(new Set());
  const directFallbackRef = useRef<Set<string>>(new Set());
  const refreshedYtRef = useRef<Set<string>>(new Set());
  const triggerAudioFallbackRef = useRef<
    ((song: Song | null, errorCode: number, c: any) => void) | null
  >(null);
  const fetchYtIdsRef = useRef<
    ((song: Song | null, forceRefresh?: boolean) => Promise<string[]>) | null
  >(null);

  const [queue, setQueue] = useState<Song[]>(() => load("av_queue", []));
  const [currentIndex, setCurrentIndex] = useState<number>(() => load("av_index", -1));
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState<number>(() => load("av_progress", 0));
  const [duration, setDuration] = useState(0);
  const [actualDuration, setActualDuration] = useState(0);
  const [volume, setVolumeState] = useState<number>(() => {
    const saved = load("av_volume", 1.0);
    return typeof saved === "number" ? Math.max(0, Math.min(1, saved)) : 1.0;
  });
  const [muted, setMuted] = useState<boolean>(() => load("av_muted", false));
  const [shuffle, setShuffle] = useState<boolean>(() => load("av_shuffle", false));
  const [repeat, setRepeat] = useState<"off" | "all" | "one">(() => load("av_repeat", "off"));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [ytReady, setYtReady] = useState(false);
  const [needsPlaybackTap, setNeedsPlaybackTap] = useState(false);
  const autoplayRef = useRef(true);
  const crossfadeRef = useRef(false);
  const audioQualityRef = useRef("high");

  // Synchronize playback engine settings dynamically with user settings
  useEffect(() => {
    if (settings) {
      if (typeof settings.autoplay === "boolean") autoplayRef.current = settings.autoplay;
      if (typeof settings.crossfade === "boolean") crossfadeRef.current = settings.crossfade;
      if (settings.audioQuality) audioQualityRef.current = settings.audioQuality;
    } else {
      try {
        const uid = user?.userId || user?.user_id || user?.id;
        const key = uid ? `av_u_${uid}_settings` : "av_settings_cache";
        const cached = JSON.parse(localStorage.getItem(key) || "{}");
        if (typeof cached.autoplay === "boolean") autoplayRef.current = cached.autoplay;
        if (typeof cached.crossfade === "boolean") crossfadeRef.current = cached.crossfade;
        if (cached.audioQuality) audioQualityRef.current = cached.audioQuality;
      } catch {}
    }
  }, [settings, user]);
  const fadeIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const isFadingOutRef = useRef(false);
  const resumeTimeRef = useRef(0);
  const pendingStartSecRef = useRef(0);
  const seekLockUntilRef = useRef<number>(0);
  const seekTargetRef = useRef<number>(0);
  const smoothTimeRef = useRef<number>(0);
  const lastPerfNowRef = useRef<number>(0);
  const isInitialPlayingMount = useRef(true);

  const resolvePendingAudioSeek = useCallback((rawTime: number): number | null => {
    if (pendingStartSecRef.current <= 0) return rawTime;
    const targetStart = pendingStartSecRef.current;
    const nowPerf = typeof performance !== "undefined" ? performance.now() : 0;
    if (rawTime >= targetStart - 0.75 || nowPerf >= seekLockUntilRef.current) {
      pendingStartSecRef.current = 0;
      seekLockUntilRef.current = 0;
      return rawTime;
    }
    return null;
  }, []);

  const armAudioStartSeek = useCallback((audio: HTMLAudioElement, startSec: number) => {
    smoothTimeRef.current = startSec;
    lastPerfNowRef.current = typeof performance !== "undefined" ? performance.now() : 0;
    if (startSec > 0) {
      const nowPerf = typeof performance !== "undefined" ? performance.now() : 0;
      pendingStartSecRef.current = startSec;
      seekTargetRef.current = startSec;
      seekLockUntilRef.current = nowPerf + 3500;
      progressRef.current = startSec;
      const applyTime = () => {
        try {
          if (pendingStartSecRef.current > 0) {
            audio.currentTime = pendingStartSecRef.current;
          }
        } catch {}
      };
      audio.addEventListener("loadedmetadata", applyTime, { once: true });
      audio.addEventListener("canplay", applyTime, { once: true });
      audio.addEventListener("playing", applyTime, { once: true });
    } else {
      pendingStartSecRef.current = 0;
    }
  }, []);
  const autoResumedRef = useRef(false);
  const ytStartTimerRef = useRef<NodeJS.Timeout | null>(null);
  const ytActiveSongIdRef = useRef<string | null>(null);
  const audioActiveSongIdRef = useRef<string | null>(null);
  const shufflePoolRef = useRef<number[]>([]);
  const playedHistoryRef = useRef<number[]>([]);

  const currentSong = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;
  const currentSongRef = useRef(currentSong);
  currentSongRef.current = currentSong;
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;
  const shuffleRef = useRef(shuffle);
  shuffleRef.current = shuffle;
  const repeatRef = useRef(repeat);
  repeatRef.current = repeat;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const durationRef = useRef(duration);
  durationRef.current = duration;
  const userExplicitlyPausedRef = useRef(false);
  const lastToggleTimestampRef = useRef<number>(0);
  const assertMediaSessionRef = useRef<((song?: Song | null, playing?: boolean) => void) | null>(null);

  const isAuthed = useCallback(() => {
    return !!user || (typeof window !== "undefined" && !!localStorage.getItem("av_token"));
  }, [user]);

  const setupAutoplayFallback = useCallback((retryFn?: () => void) => {
    const onInteract = () => {
      window.removeEventListener("click", onInteract);
      window.removeEventListener("pointerdown", onInteract);
      window.removeEventListener("keydown", onInteract);
      window.removeEventListener("touchstart", onInteract);
      if (retryFn) retryFn();
    };
    window.addEventListener("click", onInteract, { once: true });
    window.addEventListener("pointerdown", onInteract, { once: true });
    window.addEventListener("keydown", onInteract, { once: true });
    window.addEventListener("touchstart", onInteract, { once: true });
  }, []);

  const hasYtPlayer = useCallback(() => {
    return !!(
      ytRef.current &&
      typeof ytRef.current.getPlayerState === "function" &&
      typeof ytRef.current.loadVideoById === "function"
    );
  }, []);

  const armMobileStartWatchdog = useCallback(() => {
    if (ytStartTimerRef.current) clearTimeout(ytStartTimerRef.current);
    // Never kill playback with watchdog when tab is backgrounded / screen off or auto-transitioning
    if (typeof document !== "undefined" && document.hidden) return;

    ytStartTimerRef.current = setTimeout(() => {
      try {
        if (typeof document !== "undefined" && document.hidden) return;
        const state = ytRef.current?.getPlayerState?.();
        if (engineRef.current === "yt" && [-1, 2, 3, 5].includes(state)) {
          if (!userExplicitlyPausedRef.current) {
            // User intends to keep playing (e.g. after skip) — kickstart video instead of stopping!
            try {
              ytRef.current?.playVideo?.();
            } catch {}
          } else {
            setLoading(false);
            setIsPlaying(false);
            setNeedsPlaybackTap(true);
            setupAutoplayFallback(() => {
              try {
                setNeedsPlaybackTap(false);
                setIsPlaying(true);
                if (ytRef.current && typeof ytRef.current.playVideo === "function") {
                  ytRef.current.playVideo();
                }
              } catch {}
            });
          }
        }
      } catch {}
    }, 4500);
  }, [setupAutoplayFallback]);

  const applyMasteringProfile = useCallback((quality = audioQualityRef.current) => {
    const bass = audioBassShelfRef.current;
    const presence = audioPresenceRef.current;
    const air = audioAirShelfRef.current;
    const ctx = audioContextRef.current;
    if (!bass || !presence || !air || !ctx) return;

    const now = ctx.currentTime || 0;
    if (quality === "low") {
      bass.gain.setTargetAtTime(1.2, now, 0.02);
      presence.gain.setTargetAtTime(1.0, now, 0.02);
      air.gain.setTargetAtTime(1.0, now, 0.02);
    } else if (quality === "normal") {
      bass.gain.setTargetAtTime(1.8, now, 0.02);
      presence.gain.setTargetAtTime(1.6, now, 0.02);
      air.gain.setTargetAtTime(1.6, now, 0.02);
    } else {
      // High-Fidelity Loud Studio Mastering Profile ("high"):
      // Punchy 75Hz bass (+2.4 dB), 3.1kHz vocal clarity (+2.2 dB), 11kHz hi-res air (+2.2 dB)
      bass.gain.setTargetAtTime(2.4, now, 0.02);
      presence.gain.setTargetAtTime(2.2, now, 0.02);
      air.gain.setTargetAtTime(2.2, now, 0.02);
    }
  }, []);

  const ensureDirectAudioBoost = useCallback(() => {
    const audio = audioRef.current;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!audio || !AudioContextClass) return false;

    try {
      if (!audioContextRef.current) {
        const context = new AudioContextClass({ latencyHint: "playback" });
        const source = context.createMediaElementSource(audio);

        // 1. Sub-Bass DC & Rumble Filter (High-Pass @ 26 Hz) — frees up headroom for clean high loudness
        const highpass = context.createBiquadFilter();
        highpass.type = "highpass";
        highpass.frequency.value = 26;
        highpass.Q.value = 0.707;

        // 2. Clean Low-End Punch Bass Shelf (Low-Shelf @ 75 Hz, +2.4 dB)
        const bassShelf = context.createBiquadFilter();
        bassShelf.type = "lowshelf";
        bassShelf.frequency.value = 75;
        bassShelf.gain.value = 2.4;

        // 3. Vocal & Instrument Presence (Peaking @ 3100 Hz, Q 0.85, +2.2 dB)
        const presence = context.createBiquadFilter();
        presence.type = "peaking";
        presence.frequency.value = 3100;
        presence.Q.value = 0.85;
        presence.gain.value = 2.2;

        // 4. Studio Brilliance & Air (High-Shelf @ 11000 Hz, +2.2 dB)
        const airShelf = context.createBiquadFilter();
        airShelf.type = "highshelf";
        airShelf.frequency.value = 11000;
        airShelf.gain.value = 2.2;

        // 5. Stage-1 Transparent Mastering Glue Compressor (-6.0 dB threshold, 2.2:1 ratio)
        const glueCompressor = context.createDynamicsCompressor();
        glueCompressor.threshold.value = -6.0;
        glueCompressor.knee.value = 8.0;
        glueCompressor.ratio.value = 2.2;
        glueCompressor.attack.value = 0.012;
        glueCompressor.release.value = 0.065;

        // 6. Clean Steady Loudness Gain Stage (+3.15x / +10.0 dB)
        const gain = context.createGain();
        const initialVol = mutedRef.current ? 0 : Math.max(0, Math.min(1, volumeRef.current));
        gain.gain.value = initialVol * DIRECT_AUDIO_BOOST;

        // 7. Stage-2 True-Peak Brickwall Safety Limiter (@ -0.2 dBFS, 20:1 ratio — zero clipping)
        const brickwallLimiter = context.createDynamicsCompressor();
        brickwallLimiter.threshold.value = -0.2;
        brickwallLimiter.knee.value = 0.5;
        brickwallLimiter.ratio.value = 20;
        brickwallLimiter.attack.value = 0.001;
        brickwallLimiter.release.value = 0.035;

        source.connect(highpass);
        highpass.connect(bassShelf);
        bassShelf.connect(presence);
        presence.connect(airShelf);
        airShelf.connect(glueCompressor);
        glueCompressor.connect(gain);
        gain.connect(brickwallLimiter);
        brickwallLimiter.connect(context.destination);

        audioContextRef.current = context;
        audioSourceNodeRef.current = source;
        audioHighpassRef.current = highpass;
        audioBassShelfRef.current = bassShelf;
        audioPresenceRef.current = presence;
        audioAirShelfRef.current = airShelf;
        audioGlueCompressorRef.current = glueCompressor;
        audioGainNodeRef.current = gain;
        audioCompressorRef.current = brickwallLimiter;
        applyMasteringProfile(audioQualityRef.current);
      }
      if (audioContextRef.current.state === "suspended") {
        audioContextRef.current.resume().catch(() => {});
      }
      audioBoostActiveRef.current = true;
      return true;
    } catch {
      audioBoostActiveRef.current = false;
      return false;
    }
  }, [applyMasteringProfile]);

  // Automatically unlock/resume Web Audio API on first mobile/desktop user gesture
  useEffect(() => {
    const unlockAudioContext = () => {
      const ctx = audioContextRef.current;
      if (ctx && ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
    };
    window.addEventListener("touchstart", unlockAudioContext, { passive: true });
    window.addEventListener("pointerdown", unlockAudioContext, { passive: true });
    window.addEventListener("keydown", unlockAudioContext, { passive: true });
    return () => {
      window.removeEventListener("touchstart", unlockAudioContext);
      window.removeEventListener("pointerdown", unlockAudioContext);
      window.removeEventListener("keydown", unlockAudioContext);
    };
  }, []);

  // Safe apply volume directly to active engines without triggering fade loops
  const applyEngineVolume = useCallback(
    (vol: number) => {
      const targetVol = mutedRef.current ? 0 : Math.max(0, Math.min(1, vol));
      if (audioRef.current) {
        try {
          if (audioBoostActiveRef.current && audioGainNodeRef.current) {
            audioRef.current.volume = 1;
            const targetGain = targetVol * DIRECT_AUDIO_BOOST;
            const gainParam = audioGainNodeRef.current.gain;
            const now = audioContextRef.current?.currentTime || 0;
            try {
              gainParam.cancelScheduledValues(now);
              gainParam.setValueAtTime(targetGain, now);
            } catch {}
            gainParam.value = targetGain;
          } else {
            audioRef.current.volume = targetVol;
          }
        } catch {}
      }
      if (ytRef.current && ytReadyRef.current && hasYtPlayer()) {
        try {
          if (mutedRef.current) {
            ytRef.current.mute();
          } else {
            ytRef.current.unMute();
            ytRef.current.setVolume(Math.round(targetVol * 100));
          }
        } catch {}
      }
    },
    [hasYtPlayer]
  );

  // Stop any active fading interval
  const clearFader = useCallback(() => {
    if (fadeIntervalRef.current) {
      clearInterval(fadeIntervalRef.current);
      fadeIntervalRef.current = null;
    }
    isFadingOutRef.current = false;
  }, []);

  // Smooth Fade In (starts from 0 to user's set volume)
  const fadeInCurrentTrack = useCallback(
    (durationMs = 1500) => {
      if (!crossfadeRef.current || mutedRef.current) {
        applyEngineVolume(volumeRef.current);
        return;
      }
      clearFader();
      const targetVol = volumeRef.current;
      if (targetVol <= 0) {
        applyEngineVolume(0);
        return;
      }
      const steps = 15;
      const intervalTime = Math.max(20, Math.floor(durationMs / steps));
      let step = 0;
      applyEngineVolume(0);

      fadeIntervalRef.current = setInterval(() => {
        step++;
        const curVol = (step / steps) * targetVol;
        applyEngineVolume(curVol);
        if (step >= steps) {
          clearFader();
          applyEngineVolume(targetVol);
        }
      }, intervalTime);
    },
    [applyEngineVolume, clearFader]
  );

  // Smooth Fade Out (fades down then invokes callback on complete)
  const fadeOutCurrentTrack = useCallback(
    (onComplete?: () => void, durationMs = 1200) => {
      if (!crossfadeRef.current || mutedRef.current) {
        clearFader();
        if (onComplete) onComplete();
        return;
      }
      clearFader();
      isFadingOutRef.current = true;
      const startVol = volumeRef.current;
      if (startVol <= 0) {
        clearFader();
        if (onComplete) onComplete();
        return;
      }
      const steps = 12;
      const intervalTime = Math.max(20, Math.floor(durationMs / steps));
      let step = 0;

      fadeIntervalRef.current = setInterval(() => {
        step++;
        const curVol = Math.max(0, startVol * (1 - step / steps));
        applyEngineVolume(curVol);
        if (step >= steps) {
          clearFader();
          applyEngineVolume(0);
          if (onComplete) onComplete();
        }
      }, intervalTime);
    },
    [applyEngineVolume, clearFader]
  );

  const recordHistory = useCallback(
    (song: Song) => {
      if (!song) return;
      const isSaveHistoryEnabled = settings ? settings.saveHistory !== false : true;

      if (!isSaveHistoryEnabled) return;

      if (addHistoryEntry) addHistoryEntry(song);
      api.post("/history", song).catch(() => {});
    },
    [addHistoryEntry, settings]
  );

  const loadAndPlayRef = useRef<((song: Song, startSeconds?: number) => void) | null>(null);

  // ---- YouTube IFrame setup ----
  useEffect(() => {
    if (window.YT && window.YT.Player) {
      initYT();
      return;
    }
    const existing = document.getElementById("yt-iframe-api");
    if (!existing) {
      const tag = document.createElement("script");
      tag.id = "yt-iframe-api";
      tag.src = "https://www.youtube.com/iframe_api";
      document.body.appendChild(tag);
    }
    window.onYouTubeIframeAPIReady = initYT;
    const checkInterval = setInterval(() => {
      if (window.YT && window.YT.Player) {
        clearInterval(checkInterval);
        initYT();
      }
    }, 100);
    return () => clearInterval(checkInterval);
    // eslint-disable-next-line
  }, []);

  function initYT() {
    if (!window.YT || !window.YT.Player) return;
    if (ytRef.current) return;
    let host = document.getElementById("yt-player");
    if (!host) {
      host = document.createElement("div");
      host.id = "yt-player";
      host.style.cssText =
        "position:fixed !important;top:-9999px !important;left:-9999px !important;width:300px !important;height:300px !important;opacity:0.001 !important;pointer-events:none !important;z-index:-9999 !important;overflow:hidden !important;";
      document.body.appendChild(host);
    } else {
      host.style.cssText =
        "position:fixed !important;top:-9999px !important;left:-9999px !important;width:300px !important;height:300px !important;opacity:0.001 !important;pointer-events:none !important;z-index:-9999 !important;overflow:hidden !important;";
    }
    ytRef.current = new window.YT.Player("yt-player", {
      host: "https://www.youtube.com",
      height: "200",
      width: "200",
      playerVars: {
        autoplay: 1,
        controls: 0,
        disablekb: 1,
        playsinline: 1,
        enablejsapi: 1,
        fs: 0,
        rel: 0,
        modestbranding: 1,
        iv_load_policy: 3,
        origin: typeof window !== "undefined" ? window.location.origin : "",
      },
      events: {
        onReady: () => {
          ytReadyRef.current = true;
          setYtReady(true);
          const ytEl = document.getElementById("yt-player");
          if (ytEl) {
            ytEl.style.cssText =
              "position:fixed !important;top:-9999px !important;left:-9999px !important;width:300px !important;height:300px !important;opacity:0.001 !important;pointer-events:none !important;z-index:-9999 !important;overflow:hidden !important;";
          }
          try {
            ytRef.current.setVolume((mutedRef.current ? 0 : volumeRef.current) * 100);
          } catch {}
          if (pendingRef.current) {
            const p = pendingRef.current;
            pendingRef.current = null;
            const playFn = playViaYTRef.current || playViaYT;
            if (p && p.song) {
              playFn(p.song, p.startSeconds || 0, p.allowAudioFallback !== false);
            } else if (p) {
              playFn(p, 0);
            }
          }
        },
        onStateChange: (e: any) => {
          const st = e.data;
          // Discard events from previous/stale video if user skipped or song is still resolving
          if (
            !ytActiveSongIdRef.current ||
            !currentSongRef.current?.id ||
            ytActiveSongIdRef.current !== currentSongRef.current.id
          ) {
            return;
          }

          if (st === 1) {
            if (userExplicitlyPausedRef.current) {
              // User explicitly paused: kill playback immediately and keep isPlaying as false!
              try {
                ytRef.current?.pauseVideo?.();
              } catch {}
              setIsPlaying(false);
              setLoading(false);
              return;
            }
            if (ytStartTimerRef.current) clearTimeout(ytStartTimerRef.current);
            setNeedsPlaybackTap(false);
            consecutiveFailuresRef.current = 0;
            setLoading(false);
            setIsPlaying(true);
            // If direct audio bridge was playing, stop it cleanly now that YouTube has audio output
            if (audioRef.current && !audioRef.current.paused && engineRef.current === "yt") {
              try {
                audioRef.current.pause();
                audioActiveSongIdRef.current = null;
              } catch {}
            }
            if (assertMediaSessionRef.current) {
              assertMediaSessionRef.current(currentSongRef.current, true);
              setTimeout(() => {
                assertMediaSessionRef.current && assertMediaSessionRef.current(currentSongRef.current, true);
              }, 500);
            }

            try {
              const ytDur = ytRef.current.getDuration ? ytRef.current.getDuration() : 0;
              const song = currentSongRef.current;
              const expectedDur = song?.duration ? Math.round(song.duration) : 0;
              // Expand tolerance to 65s for official music video intros/credits, and ensure ytDur is valid
              if (expectedDur > 30 && ytDur > 10 && Math.abs(ytDur - expectedDur) > 65) {
                const c = candidatesRef.current;
                if (c && c.ids && c.idx < c.ids.length - 1) {
                  c.idx += 1;
                  ytRef.current.loadVideoById({
                    videoId: c.ids[c.idx],
                    startSeconds: resumeTimeRef.current || 0,
                  });
                  armMobileStartWatchdog();
                  return;
                }
                if (song && song.audioUrl && ytAllowsAudioFallbackRef.current) {
                  if (song.source !== "upload") {
                    toast.info("Playing preview — correct version unavailable on this device");
                  }
                  try {
                    ytRef.current.pauseVideo();
                  } catch {}
                  playViaAudio(song, resumeTimeRef.current || 0);
                  return;
                }
              }
            } catch {}

            setIsPlaying(true);
            try {
              if (mutedRef.current) {
                ytRef.current.mute();
              } else {
                ytRef.current.unMute();
                ytRef.current.setVolume(Math.round((volumeRef.current || 1) * 100));
              }
            } catch {}
            setTimeout(() => {
              try {
                if (!mutedRef.current && ytRef.current) {
                  ytRef.current.unMute();
                  ytRef.current.setVolume(Math.round((volumeRef.current || 1) * 100));
                }
              } catch {}
            }, 100);
            if (resumeTimeRef.current > 0) {
              const target = resumeTimeRef.current;
              resumeTimeRef.current = 0;
              try {
                ytRef.current.seekTo(target, true);
              } catch {}
            }
          } else if (st === 2) {
            if (ytStartTimerRef.current) clearTimeout(ytStartTimerRef.current);
            if (userExplicitlyPausedRef.current) {
              setLoading(false);
              setIsPlaying(false);
            } else {
              // During song transitions or buffering, YouTube fires state 2 temporarily.
              // If user didn't explicitly pause, ensure playback continues without stopping!
              try {
                ytRef.current?.playVideo?.();
              } catch {}
            }
          } else if (st === 3) {
            setLoading(false);
          } else if (st === 5 || st === -1) {
            if (ytStartTimerRef.current) clearTimeout(ytStartTimerRef.current);
            if (userExplicitlyPausedRef.current) {
              setLoading(false);
              setIsPlaying(false);
            } else {
              // Video cued / unstarted after skip: trigger playback immediately so it never stops!
              try {
                ytRef.current?.playVideo?.();
              } catch {}
            }
          } else if (st === 0) {
            if (ytActiveSongIdRef.current === currentSongRef.current?.id) {
              handleEnded();
            }
          }
        },
        onError: (err: any) => {
          if (!hasYtPlayer()) return;
          if (
            !ytActiveSongIdRef.current ||
            !currentSongRef.current?.id ||
            ytActiveSongIdRef.current !== currentSongRef.current.id
          ) {
            return;
          }
          const c = candidatesRef.current;
          const errorCode = Number(err?.data || 0);
          const failedVideoId = c?.ids?.[c.idx] || "unknown";
          console.warn(
            `[Music] YouTube candidate ${failedVideoId} failed with code ${errorCode || "unknown"}`
          );
          if (c && c.ids && c.idx < c.ids.length - 1) {
            c.idx += 1;
            try {
              ytRef.current.loadVideoById({
                videoId: c.ids[c.idx],
                startSeconds: resumeTimeRef.current || 0,
              });
              armMobileStartWatchdog();
              return;
            } catch {}
          }
          const song = currentSongRef.current;
          if (song && !refreshedYtRef.current.has(song.id) && fetchYtIdsRef.current) {
            refreshedYtRef.current.add(song.id);
            fetchYtIdsRef.current(song, true).then((newIds) => {
              if (newIds && newIds.length && ytRef.current && hasYtPlayer()) {
                candidatesRef.current = { ids: newIds, idx: 0 };
                try {
                  ytRef.current.loadVideoById({
                    videoId: newIds[0],
                    startSeconds: resumeTimeRef.current || 0,
                  });
                  armMobileStartWatchdog();
                  return;
                } catch {}
              }
              if (triggerAudioFallbackRef.current) {
                triggerAudioFallbackRef.current(song, errorCode, c);
              }
            });
            return;
          }
          if (triggerAudioFallbackRef.current) {
            triggerAudioFallbackRef.current(song, errorCode, c);
          }
        },
      },
    });
  }

  const fetchYtIds = useCallback(
    async (song: Song | null, forceRefresh = false): Promise<string[]> => {
      if (!song) return [];
      const extendedSong = song as any;
      if (
        !forceRefresh &&
        extendedSong._ytResolverVersion === YOUTUBE_RESOLVER_VERSION &&
        Array.isArray(extendedSong._ytIds) &&
        extendedSong._ytIds.length
      )
        return extendedSong._ytIds;
      const songKey = `${song.id || ""}|${(song.artist || "").toLowerCase().trim()}|${(song.title || "").toLowerCase().trim()}|${Math.round(song.duration || 0)}`;
      if (!forceRefresh && inFlightYtRef.current.has(songKey)) {
        return inFlightYtRef.current.get(songKey)!;
      }
      const fetchPromise = (async () => {
        try {
          const r = await api.get("/music/youtube", {
            params: {
              title: song.title,
              artist: song.artist,
              album: song.album || undefined,
              duration: song.duration ? Math.round(song.duration) : 0,
              refresh: forceRefresh ? true : undefined,
            },
          });
          const ids: string[] = r.data.ids || [];
          extendedSong._ytIds = ids;
          extendedSong._ytResolverVersion = YOUTUBE_RESOLVER_VERSION;
          if (queueRef.current && queueRef.current.length > 0) {
            for (const item of queueRef.current) {
              if (item && item.id === song.id) {
                (item as any)._ytIds = ids;
                (item as any)._ytResolverVersion = YOUTUBE_RESOLVER_VERSION;
              }
            }
            save("av_queue", queueRef.current);
          }
          return ids;
        } catch {
          return [];
        } finally {
          inFlightYtRef.current.delete(songKey);
        }
      })();
      inFlightYtRef.current.set(songKey, fetchPromise);
      return fetchPromise;
    },
    []
  );

  useEffect(() => {
    fetchYtIdsRef.current = fetchYtIds;
  }, [fetchYtIds]);

  const consecutiveFailuresRef = useRef(0);

  const handleTrackFailure = useCallback(
    (_song: Song | null, message: string | null = null) => {
      setLoading(false);
      setIsPlaying(false);
      setError(false);
      if (message) toast.warning(message);

      consecutiveFailuresRef.current += 1;
      if (consecutiveFailuresRef.current >= 3) {
        consecutiveFailuresRef.current = 0;
        toast.error("Unable to play tracks at the moment. Please tap play to retry.");
        return;
      }

      const hasNextTrack = queue.length > currentIndex + 1 || repeatRef.current === "all";
      if (!hasNextTrack) return;

      setCurrentIndex((idx) => {
        let n = idx + 1;
        if (n >= queue.length) {
          if (repeatRef.current === "all") n = 0;
          else return idx;
        }
        const fn = loadAndPlayRef.current;
        if (fn) fn(queue[n]);
        return n;
      });
    },
    [currentIndex, queue]
  );

  const fallbackFromMasterStream = useCallback(
    (
      song: Song | null,
      failedVid: string | null,
      fallbackStartSec: number,
      allIdsOverride?: string[],
      allowAudioFallbackOverride?: boolean
    ): boolean => {
      if (!failedVid || !song) return false;
      masterStreamActiveVideoIdRef.current = null;
      const failKey = failedVid === "cloudmaster" ? `cloudmaster:${song.id}` : failedVid;
      masterStreamFailedIdsRef.current.add(failKey);
      if (currentSongRef.current?.id !== song.id) return true;

      const cIds: string[] =
        allIdsOverride || candidatesRef.current?.ids || (song as any)._ytIds || [];
      const allowFallback =
        allowAudioFallbackOverride !== undefined
          ? allowAudioFallbackOverride
          : ytAllowsAudioFallbackRef.current;

      if (startYtIframePlaybackRef.current && (cIds.length > 0 || failedVid === "cloudmaster")) {
        startYtIframePlaybackRef.current(song, cIds, fallbackStartSec, allowFallback);
        return true;
      }
      return false;
    },
    []
  );

  const playViaAudio = useCallback(
    (song: Song | null, startSeconds = 0) => {
      if (!song || !song.audioUrl) {
        if (song && !prefersDirectAudio(song) && playViaYTRef.current) {
          playViaYTRef.current(song, startSeconds, false);
          return;
        }
        handleTrackFailure(song, "Track unavailable, skipping");
        return;
      }
      const startSec = Math.max(0, Number(startSeconds) || 0);
      const audio = audioRef.current;
      if (!audio) return;
      if (ytStartTimerRef.current) clearTimeout(ytStartTimerRef.current);
      setNeedsPlaybackTap(false);
      engineRef.current = "audio";
      audioActiveSongIdRef.current = song.id;
      ytActiveSongIdRef.current = null;
      masterStreamActiveVideoIdRef.current = null;
      try {
        if (ytRef.current && typeof ytRef.current.pauseVideo === "function") {
          ytRef.current.pauseVideo();
        }
      } catch {}
      audio.crossOrigin = "anonymous";
      ensureDirectAudioBoost();
      audio.src = resolveUrl(song.audioUrl);
      applyEngineVolume(crossfadeRef.current ? 0 : volumeRef.current);
      armAudioStartSeek(audio, startSec);
      audio.load();
      const p = audio.play();
      if (p && typeof p.then === "function") {
        p.then(() => {
          fadeInCurrentTrack();
        }).catch((err) => {
          // If aborted by YouTube taking over or a pause, ignore cleanly
          if (err && err.name === "AbortError") {
            return;
          }
          if (err && err.name === "NotAllowedError") {
            setIsPlaying(false);
            setLoading(false);
            setNeedsPlaybackTap(true);
            setupAutoplayFallback(() => {
              try {
                if (audioContextRef.current?.state === "suspended") {
                  audioContextRef.current.resume().catch(() => {});
                }
                setNeedsPlaybackTap(false);
                setIsPlaying(true);
                if (startSec > 0) audio.currentTime = startSec;
                const playPromise = audio.play();
                if (playPromise && playPromise.catch) playPromise.catch(() => {});
              } catch {}
            });
          } else {
            // If YouTube is already active or in progress for this track, do not fail/skip!
            if (engineRef.current === "yt" || ytActiveSongIdRef.current === song.id) {
              return;
            }
            // For catalog tracks, YouTube is the primary player — fallback to YouTube!
            if (song && !prefersDirectAudio(song) && playViaYTRef.current) {
              playViaYTRef.current(song, startSec, false);
              return;
            }
            if (
              fallbackFromMasterStream(
                song,
                masterStreamActiveVideoIdRef.current,
                audio.currentTime || resumeTimeRef.current || 0
              )
            ) {
              return;
            }
            if (song && prefersDirectAudio(song) && !directFallbackRef.current.has(song.id)) {
              directFallbackRef.current.add(song.id);
              playViaYTRef.current?.(song, startSec, false);
              return;
            }
            handleTrackFailure(song, "Track unavailable, skipping");
          }
        });
      } else {
        fadeInCurrentTrack();
      }
    },
    [
      handleTrackFailure,
      fallbackFromMasterStream,
      fadeInCurrentTrack,
      setupAutoplayFallback,
      ensureDirectAudioBoost,
      applyEngineVolume,
      armAudioStartSeek,
    ]
  );

  const triggerAudioFallback = useCallback(
    (song: Song | null, errorCode: number, c: any) => {
      if (song && song.audioUrl && ytAllowsAudioFallbackRef.current) {
        if (song.source !== "upload") {
          const restricted = [101, 150, 153].includes(errorCode);
          const youtubeId = c?.ids?.[0];
          toast.warning(
            restricted
              ? "Publisher blocked embedded playback"
              : "Full track unavailable on this device",
            {
              description: "Playing the available 30-second preview instead.",
              action: youtubeId
                ? {
                    label: "Open YouTube",
                    onClick: () =>
                      window.open(
                        `https://www.youtube.com/watch?v=${youtubeId}`,
                        "_blank",
                        "noopener,noreferrer"
                      ),
                  }
                : undefined,
            }
          );
        }
        playViaAudio(song, resumeTimeRef.current || 0);
      } else {
        handleTrackFailure(song, null);
      }
    },
    [playViaAudio, handleTrackFailure]
  );

  useEffect(() => {
    triggerAudioFallbackRef.current = triggerAudioFallback;
  }, [triggerAudioFallback]);

  const activePlayIdRef = useRef(0);
  const skipBurstTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSkipTimestampRef = useRef<number>(0);
  const playViaYTRef = useRef<
    ((song: Song, startSeconds?: number, allowAudioFallback?: boolean) => Promise<void>) | null
  >(null);

  const startYtIframePlayback = useCallback(
    (song: Song, ids: string[], startSec = 0, allowAudioFallback = true) => {
      if (!ids || !ids.length) {
        if (allowAudioFallback && song.audioUrl) {
          playViaAudio(song, startSec);
          return;
        }
        handleTrackFailure(song, null);
        return;
      }
      masterStreamActiveVideoIdRef.current = null;
      audioActiveSongIdRef.current = null;
      try {
        if (audioRef.current && !audioRef.current.paused) {
          audioRef.current.pause();
        }
      } catch {}

      engineRef.current = "yt";
      candidatesRef.current = { ids, idx: 0 };
      ytActiveSongIdRef.current = song.id;
      if (!ytReadyRef.current || !hasYtPlayer()) {
        pendingRef.current = { song, startSeconds: startSec, allowAudioFallback };
        return;
      }
      try {
        const q = audioQualityRef.current;
        const targetQuality = q === "low" ? "small" : q === "normal" ? "medium" : "hd1080";
        if (typeof ytRef.current.setPlaybackQuality === "function") {
          ytRef.current.setPlaybackQuality(targetQuality);
        }
        applyEngineVolume(crossfadeRef.current ? 0 : volumeRef.current);
        ytRef.current.loadVideoById({
          videoId: ids[0],
          startSeconds: startSec,
          suggestedQuality: targetQuality,
        });
        try {
          ytRef.current.playVideo();
        } catch {}
        armMobileStartWatchdog();
        if (startSec > 0) {
          try {
            ytRef.current.seekTo(startSec, true);
          } catch {}
        }
        fadeInCurrentTrack();
      } catch {
        if (ids.length > 1) {
          candidatesRef.current.idx = 1;
          try {
            ytRef.current.loadVideoById({
              videoId: ids[1],
              startSeconds: startSec,
            });
            armMobileStartWatchdog();
            if (startSec > 0) ytRef.current.seekTo(startSec, true);
            fadeInCurrentTrack();
          } catch {}
        } else if (allowAudioFallback && song.audioUrl) {
          playViaAudio(song, startSec);
        } else {
          handleTrackFailure(song, null);
        }
      }
    },
    [
      playViaAudio,
      handleTrackFailure,
      hasYtPlayer,
      applyEngineVolume,
      armMobileStartWatchdog,
      fadeInCurrentTrack,
    ]
  );

  useEffect(() => {
    startYtIframePlaybackRef.current = startYtIframePlayback;
  }, [startYtIframePlayback]);

  const playViaMasterStream = useCallback(
    (song: Song, videoId: string, allIds: string[], startSeconds = 0, allowAudioFallback = true) => {
      const audio = audioRef.current;
      if (!audio || !videoId) {
        startYtIframePlayback(song, allIds, startSeconds, allowAudioFallback);
        return;
      }
      const startSec = Math.max(0, Number(startSeconds) || 0);
      if (ytStartTimerRef.current) clearTimeout(ytStartTimerRef.current);
      setNeedsPlaybackTap(false);

      engineRef.current = "audio";
      audioActiveSongIdRef.current = song.id;
      ytActiveSongIdRef.current = null;
      masterStreamActiveVideoIdRef.current = videoId;
      candidatesRef.current = { ids: allIds, idx: Math.max(0, allIds.indexOf(videoId)) };

      try {
        if (ytRef.current && typeof ytRef.current.pauseVideo === "function") {
          ytRef.current.pauseVideo();
        }
      } catch {}

      audio.crossOrigin = "anonymous";
      ensureDirectAudioBoost();
      const streamParams = new URLSearchParams();
      streamParams.set("v", STREAM_ENGINE_VERSION);
      if (song.title) streamParams.set("title", song.title);
      if (song.artist) streamParams.set("artist", song.artist);
      if (song.album) streamParams.set("album", song.album);
      if (song.duration) streamParams.set("duration", String(Math.round(song.duration)));
      const streamQuery = streamParams.toString();
      audio.src = resolveUrl(
        `/api/music/stream/${encodeURIComponent(videoId)}${streamQuery ? `?${streamQuery}` : ""}`
      );
      applyEngineVolume(crossfadeRef.current ? 0 : volumeRef.current);
      armAudioStartSeek(audio, startSec);
      audio.load();

      const p = audio.play();
      if (p && p.then) {
        p.then(() => {
          if (audioContextRef.current?.state === "suspended") {
            audioContextRef.current.resume().catch(() => {});
          }
          fadeInCurrentTrack();
        }).catch((err) => {
          if (err && err.name === "AbortError") return;
          if (err && err.name === "NotAllowedError") {
            setIsPlaying(false);
            setLoading(false);
            setNeedsPlaybackTap(true);
            setupAutoplayFallback(() => {
              try {
                if (audioContextRef.current?.state === "suspended") {
                  audioContextRef.current.resume().catch(() => {});
                }
                setNeedsPlaybackTap(false);
                setIsPlaying(true);
                if (startSec > 0) audio.currentTime = startSec;
                const playPromise = audio.play();
                if (playPromise && playPromise.then) {
                  playPromise.then(() => fadeInCurrentTrack()).catch(() => {});
                }
              } catch {}
            });
          } else {
            fallbackFromMasterStream(song, videoId, startSec, allIds, allowAudioFallback);
          }
        });
      } else {
        fadeInCurrentTrack();
      }
    },
    [
      startYtIframePlayback,
      fallbackFromMasterStream,
      ensureDirectAudioBoost,
      applyEngineVolume,
      setupAutoplayFallback,
      fadeInCurrentTrack,
      armAudioStartSeek,
    ]
  );

  useEffect(() => {
    playViaMasterStreamRef.current = playViaMasterStream;
  }, [playViaMasterStream]);

  const playViaYT = useCallback(
    async (song: Song, startSeconds = 0, allowAudioFallback = true) => {
      const playId = ++activePlayIdRef.current;
      const startSec = Math.max(0, Number(startSeconds) || 0);
      resumeTimeRef.current = startSec;
      smoothTimeRef.current = startSec;
      lastPerfNowRef.current = typeof performance !== "undefined" ? performance.now() : 0;
      ytAllowsAudioFallbackRef.current = allowAudioFallback;
      setNeedsPlaybackTap(false);
      setError(false);
      setLoading(false);
      setIsPlaying(true);
      setProgress(startSec);
      setDuration(song.duration || 0);
      setActualDuration(song.duration || 0);

      // Immediately bind song tracking so state change events are never dropped
      ytActiveSongIdRef.current = song.id;

      // Ensure previous HTML5 audio is paused while resolving the studio master
      audioActiveSongIdRef.current = null;
      masterStreamActiveVideoIdRef.current = null;
      try {
        if (audioRef.current && !audioRef.current.paused) {
          audioRef.current.pause();
        }
      } catch {}

      const cachedIds =
        (song as any)._ytResolverVersion === YOUTUBE_RESOLVER_VERSION &&
        Array.isArray((song as any)._ytIds) &&
        (song as any)._ytIds.length > 0
          ? ((song as any)._ytIds as string[])
          : null;

      const ids = cachedIds || (await fetchYtIds(song));
      if (!cachedIds && activePlayIdRef.current !== playId) return;

      if (!ids || !ids.length) {
        // Cloud Rate-Limit Resilience: Even if YouTube search returns empty IDs on a cloud datacenter IP,
        // still stream the full-length 320kbps studio master via "cloudmaster" before falling back to 30s previews!
        const cmKey = `cloudmaster:${song.id}`;
        if (song.title && song.artist && !masterStreamFailedIdsRef.current.has(cmKey)) {
          playViaMasterStream(song, "cloudmaster", [], startSec, allowAudioFallback);
          return;
        }
        if (allowAudioFallback && song.audioUrl) {
          if (audioActiveSongIdRef.current !== song.id) {
            playViaAudio(song, startSec);
          }
          return;
        }
        handleTrackFailure(song, null);
        return;
      }

      // Primary High-Output Engine: Play full-length direct AAC M4A / 320kbps MP3 studio master stream via HTML5 <audio>
      // + Balanced Web Audio API Studio Mastering DSP Chain (+2.45x Loudness Gain Stage + Limiter)!
      const primaryVid = ids.find((id) => !masterStreamFailedIdsRef.current.has(id));
      if (primaryVid) {
        playViaMasterStream(song, primaryVid, ids, startSec, allowAudioFallback);
        return;
      }

      // Fallback to YouTube IFrame if direct stream is disabled or marked unavailable
      startYtIframePlayback(song, ids, startSec, allowAudioFallback);
    },
    [
      fetchYtIds,
      handleTrackFailure,
      playViaAudio,
      playViaMasterStream,
      startYtIframePlayback,
    ]
  );

  useEffect(() => {
    playViaYTRef.current = playViaYT;
  }, [playViaYT]);

  const loadAndPlay = useCallback(
    (song: Song | null, startSeconds = 0) => {
      if (!isAuthed()) {
        promptSignIn();
        return;
      }
      if (!song) return;
      const playableSource = getPlayableTrackSource(song);
      if (!playableSource) {
        handleTrackFailure(song, null);
        return;
      }

      // Immediately unlock/resume Web Audio API synchronously inside the user's tap gesture
      // so iOS Safari & Android Chrome never suspend AudioContext after async YouTube ID resolution
      ensureDirectAudioBoost();
      if (audioContextRef.current && audioContextRef.current.state !== "running") {
        audioContextRef.current.resume().catch(() => {});
      }

      // Immediately cancel any in-flight promises and update UI state in 0ms
      userExplicitlyPausedRef.current = false;
      activePlayIdRef.current++;
      ytActiveSongIdRef.current = null;
      audioActiveSongIdRef.current = null;
      currentSongRef.current = song;
      clearFader();
      if (skipBurstTimerRef.current) {
        clearTimeout(skipBurstTimerRef.current);
        skipBurstTimerRef.current = null;
      }

      const startSec = Math.max(0, Number(startSeconds) || 0);
      directFallbackRef.current.delete(song.id);
      pendingStartSecRef.current = startSec;
      seekTargetRef.current = startSec;
      seekLockUntilRef.current =
        startSec > 0
          ? (typeof performance !== "undefined" ? performance.now() : 0) + 3500
          : 0;
      progressRef.current = startSec;
      smoothTimeRef.current = startSec;
      lastYtRawTimeRef.current = startSec;
      lastYtSamplePerfRef.current = typeof performance !== "undefined" ? performance.now() : 0;
      setError(false);
      setLoading(false);
      setIsPlaying(true);
      setProgress(startSec);
      setDuration(song.duration || 0);
      setActualDuration(song.duration || 0);

      // Start pre-fetching YouTube IDs & lyrics immediately so Now Playing opens with 0ms lyrics
      if (
        !prefersDirectAudio(song) &&
        ((song as any)._ytResolverVersion !== YOUTUBE_RESOLVER_VERSION || !(song as any)._ytIds?.length)
      ) {
        fetchYtIds(song).catch(() => {});
      }
      if (song.title && song.artist) {
        prefetchLyricsForSong(song).catch(() => {});
      }

      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      const timeSinceLastSkip = now - lastSkipTimestampRef.current;
      lastSkipTimestampRef.current = now;

      const executeEngineLoad = () => {
        if (currentSongRef.current?.id !== song.id) return;
        if (prefersDirectAudio(song)) {
          try {
            if (ytRef.current && typeof ytRef.current.pauseVideo === "function") {
              ytRef.current.pauseVideo();
            }
          } catch {}
          playViaAudio(song, startSec);
        } else {
          try {
            if (audioRef.current && !audioRef.current.paused) {
              audioRef.current.pause();
            }
          } catch {}
          playViaYT(song, startSec);
        }
      };

      // Only coalesce ultra-fast held-key repeat bursts (< 90ms between clicks); normal skips fire in 0ms
      if (timeSinceLastSkip < 90) {
        skipBurstTimerRef.current = setTimeout(executeEngineLoad, 60);
      } else {
        executeEngineLoad();
      }
    },
    [
      ensureDirectAudioBoost,
      isAuthed,
      promptSignIn,
      handleTrackFailure,
      playViaAudio,
      playViaYT,
      clearFader,
      fetchYtIds,
    ]
  );

  const currentSongId = currentSong?.id;
  useEffect(() => {
    const song = currentSongRef.current;
    if (song && user && isPlaying) {
      recordHistory(song);
    }
  }, [currentSongId, user, isPlaying, recordHistory]);

  // Aggressive Queue Pre-Warming: resolve & pre-warm upcoming/previous tracks in priority order
  useEffect(() => {
    if (currentIndex < 0 || !queue.length) return;
    const len = queue.length;
    const offsets = [1, 2, 3, -1, 4, 5];
    const seenIdx = new Set<number>();
    const upcoming: Song[] = [];
    for (const off of offsets) {
      const idx = (((currentIndex + off) % len) + len) % len;
      if (idx !== currentIndex && !seenIdx.has(idx) && queue[idx]) {
        seenIdx.add(idx);
        upcoming.push(queue[idx]);
      }
    }

    const knownVideoIds: string[] = [];
    upcoming.forEach((s, idx) => {
      if (!s || !s.title || !s.artist) return;
      if (idx < 3) {
        prefetchLyricsForSong(s).catch(() => {});
      }
      if (prefersDirectAudio(s)) return;
      if (
        (s as any)._ytResolverVersion === YOUTUBE_RESOLVER_VERSION &&
        Array.isArray((s as any)._ytIds) &&
        (s as any)._ytIds.length > 0
      ) {
        const primaryId = String((s as any)._ytIds[0] || "").trim();
        if (primaryId && !prewarmedVideoIdsRef.current.has(primaryId)) {
          prewarmedVideoIdsRef.current.add(primaryId);
          knownVideoIds.push(primaryId);
        }
      } else if (!attemptedYtResolveIdsRef.current.has(s.id)) {
        attemptedYtResolveIdsRef.current.add(s.id);
        fetchYtIds(s).catch(() => {});
      }
    });

    if (knownVideoIds.length > 0) {
      api.post("/music/prewarm", { ids: knownVideoIds }).catch(() => {});
    }
  }, [currentIndex, queue, fetchYtIds]);

  useEffect(() => {
    loadAndPlayRef.current = loadAndPlay;
  }, [loadAndPlay]);

  useEffect(() => {
    if (!autoResumedRef.current) {
      autoResumedRef.current = true;
      const initialQueue = load<Song[]>("av_queue", []);
      const initialIndex = load<number>("av_index", -1);
      const savedProgress = load<number>("av_progress", 0);

      if (initialIndex >= 0 && initialIndex < initialQueue.length) {
        const songToPlay = initialQueue[initialIndex];
        if (songToPlay) {
          currentSongRef.current = songToPlay;
          setProgress(savedProgress > 0 ? savedProgress : 0);
          setDuration(songToPlay.duration || 0);
          setActualDuration(songToPlay.duration || 0);
          // Restore in clean paused state on page reload (no unwanted auto-play)
          setIsPlaying(false);
          userExplicitlyPausedRef.current = true;
          save("av_playing", false);
          // Immediately pre-warm the restored song's studio master stream & lyrics in background so opening Lyrics or pressing Play is instant!
          if (songToPlay.title && songToPlay.artist) {
            prefetchLyricsForSong(songToPlay).catch(() => {});
          }
          if (!prefersDirectAudio(songToPlay) && songToPlay.title && songToPlay.artist) {
            const hasFreshIds =
              (songToPlay as any)._ytResolverVersion === YOUTUBE_RESOLVER_VERSION &&
              Array.isArray((songToPlay as any)._ytIds) &&
              (songToPlay as any)._ytIds.length > 0;
            if (hasFreshIds) {
              const primaryId = String((songToPlay as any)._ytIds[0] || "").trim();
              if (primaryId && !prewarmedVideoIdsRef.current.has(primaryId)) {
                prewarmedVideoIdsRef.current.add(primaryId);
                api.post("/music/prewarm", { ids: [primaryId] }).catch(() => {});
              }
            } else if (!attemptedYtResolveIdsRef.current.has(songToPlay.id)) {
              attemptedYtResolveIdsRef.current.add(songToPlay.id);
              fetchYtIds(songToPlay).catch(() => {});
            }
          }
        }
      }
    }
  }, [fetchYtIds]);

  const playSong = useCallback(
    (song: Song, list: Song[] | null = null, index: number | null = null) => {
      if (!isAuthed()) {
        promptSignIn();
        return;
      }
      playedHistoryRef.current = [];
      shufflePoolRef.current = [];
      if (list && list.length) {
        const idx = index != null ? index : list.findIndex((s) => s.id === song.id);
        const i = idx >= 0 ? idx : 0;
        setQueue(list);
        setCurrentIndex(i);
        loadAndPlay(list[i]);
      } else {
        setQueue([song]);
        setCurrentIndex(0);
        loadAndPlay(song);
        if (song.artist) {
          api
            .get("/music/search", { params: { q: song.artist, limit: 15 } })
            .then((res) => {
              const results: Song[] = res.data?.songs || res.data?.results || [];
              const moreSongs = results.filter((s) => s && s.id !== song.id);
              if (moreSongs.length > 0) {
                setQueue((currentQ) => {
                  if (currentQ.length <= 1 && currentQ[0]?.id === song.id) {
                    return [song, ...moreSongs];
                  }
                  return currentQ;
                });
              }
            })
            .catch(() => {});
        }
      }
    },
    [loadAndPlay, isAuthed, promptSignIn]
  );

  const playCollection = useCallback(
    (list: Song[], startIndex = 0, doShuffle = false) => {
      if (!isAuthed()) {
        promptSignIn();
        return;
      }
      if (!list || !list.length) return;
      playedHistoryRef.current = [];
      shufflePoolRef.current = [];
      let finalList = [...list],
        idx = startIndex;
      if (doShuffle) {
        const first = list[startIndex];
        const rest = list.filter((_, i) => i !== startIndex);
        for (let i = rest.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [rest[i], rest[j]] = [rest[j], rest[i]];
        }
        finalList = [first, ...rest];
        idx = 0;
        setShuffle(true);
      }
      setQueue(finalList);
      setCurrentIndex(idx);
      loadAndPlay(finalList[idx]);
    },
    [loadAndPlay, isAuthed, promptSignIn]
  );

  const togglePlay = useCallback(() => {
    if (!isAuthed()) {
      promptSignIn();
      return;
    }
    if (!currentSong) return;

    // 250ms debounce guard: prevents rapid spam clicking and ghost double-taps
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (now - lastToggleTimestampRef.current < 250) {
      return;
    }
    lastToggleTimestampRef.current = now;

    // Check user intent from current playback state
    if (isPlayingRef.current) {
      // Intent: PAUSE
      userExplicitlyPausedRef.current = true;
      clearFader();
      setLoading(false);
      setIsPlaying(false);
      try {
        if (ytRef.current && typeof ytRef.current.pauseVideo === "function") {
          ytRef.current.pauseVideo();
        }
      } catch {}
      try {
        if (audioRef.current && !audioRef.current.paused) {
          audioRef.current.pause();
        }
      } catch {}
      try {
        if (assertMediaSessionRef.current) {
          assertMediaSessionRef.current(currentSongRef.current, false);
        } else if (typeof navigator !== "undefined" && "mediaSession" in navigator) {
          navigator.mediaSession.playbackState = "paused";
        }
      } catch {}
      return;
    }

    // Intent: PLAY
    userExplicitlyPausedRef.current = false;
    setNeedsPlaybackTap(false);
    setIsPlaying(true);

    ensureDirectAudioBoost();
    if (audioContextRef.current && audioContextRef.current.state !== "running") {
      audioContextRef.current.resume().catch(() => {});
    }

    if (engineRef.current === "yt") {
      const yt = ytRef.current;
      if (
        yt &&
        typeof yt.playVideo === "function" &&
        ytReadyRef.current &&
        ytActiveSongIdRef.current === currentSong.id
      ) {
        try {
          yt.playVideo();
          armMobileStartWatchdog();
          fadeInCurrentTrack(800);
          return;
        } catch {}
      }
      loadAndPlay(currentSong, progress);
    } else {
      const audio = audioRef.current;
      if (!audio || !audio.src || audioActiveSongIdRef.current !== currentSong.id) {
        loadAndPlay(currentSong, progress);
      } else {
        audio
          .play()
          .then(() => fadeInCurrentTrack(800))
          .catch(() => {
            setIsPlaying(false);
            setNeedsPlaybackTap(true);
            setError(true);
          });
      }
    }
  }, [
    ensureDirectAudioBoost,
    isAuthed,
    promptSignIn,
    currentSong,
    progress,
    loadAndPlay,
    fadeInCurrentTrack,
    armMobileStartWatchdog,
    clearFader,
  ]);

  const playIndex = useCallback(
    (idx: number) => {
      if (!isAuthed()) {
        promptSignIn();
        return;
      }
      const q = queueRef.current;
      if (idx < 0 || idx >= q.length) return;
      if (currentIndexRef.current >= 0 && currentIndexRef.current !== idx) {
        playedHistoryRef.current.push(currentIndexRef.current);
        if (playedHistoryRef.current.length > 50) playedHistoryRef.current.shift();
      }
      setCurrentIndex(idx);
      loadAndPlay(q[idx]);
    },
    [isAuthed, promptSignIn, loadAndPlay]
  );

  const next = useCallback(
    async (auto = false) => {
      const q = queueRef.current;
      const idx = currentIndexRef.current;
      if (!q.length) return;

      if (idx >= 0) {
        playedHistoryRef.current.push(idx);
        if (playedHistoryRef.current.length > 50) {
          playedHistoryRef.current.shift();
        }
      }

      let n: number;
      if (shuffleRef.current && q.length > 1) {
        if (!shufflePoolRef.current.length) {
          const pool = q.map((_, i) => i).filter((i) => i !== idx);
          for (let i = pool.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [pool[i], pool[j]] = [pool[j], pool[i]];
          }
          shufflePoolRef.current = pool;
        }
        n = shufflePoolRef.current.pop() ?? (idx + 1) % q.length;
      } else {
        n = idx + 1;
      }

      if (n >= q.length) {
        if (auto && repeatRef.current !== "all") {
          if (autoplayRef.current && q.length > 0) {
            const lastSong = q[q.length - 1];
            if (lastSong?.artist) {
              try {
                const res = await api.get("/music/search", {
                  params: { q: lastSong.artist, limit: 15 },
                });
                const results: Song[] = res.data?.songs || res.data?.results || [];
                const existingIds = new Set(q.map((s) => s.id));
                const moreSongs = results.filter((s) => s && !existingIds.has(s.id));
                if (moreSongs.length > 0) {
                  const newQ = [...q, ...moreSongs];
                  setQueue(newQ);
                  setCurrentIndex(q.length);
                  loadAndPlay(moreSongs[0]);
                  return;
                }
              } catch {}
            }
          }
          setIsPlaying(false);
          return;
        }
        n = 0;
      }

      const playNextTrack = () => {
        setCurrentIndex(n);
        loadAndPlay(q[n]);
      };

      if (auto && crossfadeRef.current && typeof document !== "undefined" && !document.hidden) {
        fadeOutCurrentTrack(() => {
          playNextTrack();
        }, 800);
      } else {
        playNextTrack();
      }
    },
    [loadAndPlay, fadeOutCurrentTrack]
  );

  const seek = useCallback((time: number) => {
    const target = Math.max(0, Number(time) || 0);
    const now = typeof performance !== "undefined" ? performance.now() : 0;
    pendingStartSecRef.current = 0;
    resumeTimeRef.current = target;
    progressRef.current = target;
    seekTargetRef.current = target;
    seekLockUntilRef.current = now + 550;
    lastYtRawTimeRef.current = target;
    lastYtSamplePerfRef.current = now;
    smoothTimeRef.current = target;
    lastPerfNowRef.current = now;
    setLoading(false);
    setProgress(target);
    if (engineRef.current === "yt") {
      const yt = ytRef.current;
      if (yt && typeof yt.seekTo === "function") {
        yt.seekTo(target, true);
      }
    } else {
      const a = audioRef.current;
      if (a && !isNaN(a.duration)) {
        a.currentTime = target;
      }
    }
  }, []);

  const prev = useCallback(() => {
    const q = queueRef.current;
    const idx = currentIndexRef.current;
    if (!q.length) return;

    // Standard media player UX: If past 3 seconds into song, rewind to start
    if (progress > 3) {
      seek(0);
      setProgress(0);
      return;
    }

    let p: number;
    if (playedHistoryRef.current.length > 0) {
      const popped = playedHistoryRef.current.pop()!;
      if (popped >= 0 && popped < q.length && popped !== idx) {
        p = popped;
      } else {
        p = idx - 1 < 0 ? q.length - 1 : idx - 1;
      }
    } else {
      p = idx - 1 < 0 ? q.length - 1 : idx - 1;
    }

    setCurrentIndex(p);
    loadAndPlay(q[p]);
  }, [progress, seek, loadAndPlay]);

  const setVolume = useCallback(
    (v: number) => {
      setVolumeState(v);
      if (v > 0 && muted) setMuted(false);
    },
    [muted]
  );
  const toggleMute = useCallback(() => setMuted((m) => !m), []);
  const toggleShuffle = useCallback(() => {
    setShuffle((s) => {
      const nextVal = !s;
      if (nextVal) {
        shufflePoolRef.current = [];
      }
      return nextVal;
    });
  }, []);
  const toggleRepeat = useCallback(() => {
    setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off"));
  }, []);

  const handleEnded = useCallback(() => {
    if (repeatRef.current === "one") {
      pendingStartSecRef.current = 0;
      seekLockUntilRef.current = 0;
      setProgress(0);
      if (engineRef.current === "yt") {
        const yt = ytRef.current;
        if (yt && typeof yt.seekTo === "function") {
          yt.seekTo(0, true);
          if (typeof yt.playVideo === "function") yt.playVideo();
        }
      } else if (audioRef.current) {
        audioRef.current.currentTime = 0;
        const playPromise = audioRef.current.play();
        if (playPromise && playPromise.catch) playPromise.catch(() => {});
      }
      setIsPlaying(true);
      return;
    }
    if (!autoplayRef.current && currentIndexRef.current >= queueRef.current.length - 1 && repeatRef.current === "off") {
      setIsPlaying(false);
      return;
    }
    next(true);
  }, [next]);

  const addToQueue = useCallback(
    (song: Song, silent = false) => {
      if (!isAuthed()) {
        promptSignIn();
        return;
      }
      setQueue((q) => (q.some((s) => s.id === song.id) ? q : [...q, song]));
      if (!silent) {
        toast.success("Added to queue", { description: song.title });
      }
    },
    [isAuthed, promptSignIn]
  );

  const playNext = useCallback(
    (song: Song) => {
      if (!isAuthed()) {
        promptSignIn();
        return;
      }
      setQueue((q) => {
        const filtered = q.filter((s) => s.id !== song.id);
        const at = currentIndex + 1;
        return [...filtered.slice(0, at), song, ...filtered.slice(at)];
      });
      toast.success("Playing next", { description: song.title });
    },
    [currentIndex, isAuthed, promptSignIn]
  );

  const clearQueue = useCallback(() => {
    activePlayIdRef.current++;
    ytActiveSongIdRef.current = null;
    audioActiveSongIdRef.current = null;
    pendingStartSecRef.current = 0;
    seekLockUntilRef.current = 0;
    playedHistoryRef.current = [];
    shufflePoolRef.current = [];
    clearFader();
    try {
      if (engineRef.current === "yt") ytRef.current?.stopVideo();
      else audioRef.current?.pause();
    } catch {}
    if (ytStartTimerRef.current) clearTimeout(ytStartTimerRef.current);
    setNeedsPlaybackTap(false);
    setQueue([]);
    setCurrentIndex(-1);
    setLoading(false);
    setIsPlaying(false);
    setProgress(0);
    save("av_progress", 0);
    save("av_playing", false);
  }, [clearFader]);

  const removeFromQueue = useCallback(
    (index: number) => {
      const q = queueRef.current;
      if (!q.length || index < 0 || index >= q.length) return;

      if (q.length === 1 && index === 0) {
        clearQueue();
        return;
      }

      const curr = currentIndexRef.current;
      const newQ = q.filter((_, i) => i !== index);
      setQueue(newQ);

      if (index < curr) {
        setCurrentIndex(curr - 1);
      } else if (index === curr) {
        const nextIdx = curr < newQ.length ? curr : newQ.length - 1;
        setCurrentIndex(nextIdx);
        if (newQ[nextIdx]) {
          loadAndPlay(newQ[nextIdx]);
        } else {
          clearQueue();
        }
      }
    },
    [clearQueue, loadAndPlay]
  );

  const reorderQueue = useCallback((from: number, to: number) => {
    setQueue((q) => {
      const a = [...q];
      const [m] = a.splice(from, 1);
      a.splice(to, 0, m);
      return a;
    });
    setCurrentIndex((curr) => {
      if (curr === from) return to;
      if (from < curr && to >= curr) return curr - 1;
      if (from > curr && to <= curr) return curr + 1;
      return curr;
    });
  }, []);

  // HTML5 audio events
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onTime = () => {
      if (
        engineRef.current === "audio" &&
        audioActiveSongIdRef.current === currentSongRef.current?.id
      ) {
        const resolved = resolvePendingAudioSeek(audio.currentTime || 0);
        if (resolved !== null) {
          setProgress(resolved);
          if (!audio.paused && resolved > 0) setLoading(false);
        }
      }
    };
    const onMeta = () => {
      if (
        engineRef.current === "audio" &&
        audioActiveSongIdRef.current === currentSongRef.current?.id
      ) {
        const realDur = audio.duration && isFinite(audio.duration) ? audio.duration : 0;
        if (realDur > 0) {
          setActualDuration(realDur);
          setDuration(Math.max(currentSongRef.current?.duration || 0, realDur));
        }
        if (
          !audio.paused &&
          audio.readyState >= 3 &&
          resolvePendingAudioSeek(audio.currentTime || 0) !== null
        ) {
          setLoading(false);
        }
      }
    };
    const onPlaying = () => {
      if (audioContextRef.current && audioContextRef.current.state !== "running") {
        audioContextRef.current.resume().catch(() => {});
      }
      if (
        engineRef.current === "audio" &&
        audioActiveSongIdRef.current === currentSongRef.current?.id &&
        resolvePendingAudioSeek(audio.currentTime || 0) !== null
      ) {
        setLoading(false);
      }
    };
    const onCanPlay = () => {
      if (
        engineRef.current === "audio" &&
        audioActiveSongIdRef.current === currentSongRef.current?.id &&
        !audio.paused &&
        resolvePendingAudioSeek(audio.currentTime || 0) !== null
      ) {
        setLoading(false);
      }
    };
    const onPlay = () => {
      if (
        engineRef.current === "audio" &&
        audioActiveSongIdRef.current === currentSongRef.current?.id
      ) {
        consecutiveFailuresRef.current = 0;
        setNeedsPlaybackTap(false);
        setIsPlaying(true);
        if (
          audio.readyState >= 3 &&
          resolvePendingAudioSeek(audio.currentTime || 0) !== null
        ) {
          setLoading(false);
        }
      }
    };
    const onPause = () => {
      if (
        engineRef.current === "audio" &&
        audioActiveSongIdRef.current === currentSongRef.current?.id
      ) {
        setIsPlaying(false);
      }
    };
    const onEnded = () => {
      if (
        engineRef.current === "audio" &&
        audioActiveSongIdRef.current === currentSongRef.current?.id
      ) {
        handleEnded();
      }
    };
    const onErr = () => {
      if (
        engineRef.current !== "audio" ||
        audioActiveSongIdRef.current !== currentSongRef.current?.id
      ) {
        return;
      }
      const song = currentSongRef.current;
      // If YouTube has already taken over or is active, ignore HTML5 audio errors
      if (ytActiveSongIdRef.current === song?.id) {
        return;
      }
      if (
        fallbackFromMasterStream(
          song,
          masterStreamActiveVideoIdRef.current,
          audio.currentTime || resumeTimeRef.current || 0
        )
      ) {
        return;
      }

      if (song && prefersDirectAudio(song) && !directFallbackRef.current.has(song.id)) {
        directFallbackRef.current.add(song.id);
        toast.warning("Direct stream unavailable. Trying an alternate source.");
        playViaYTRef.current?.(song, audio.currentTime || 0, false);
      } else if (song && !prefersDirectAudio(song) && playViaYTRef.current) {
        // Direct audio preview bridge failed for catalog track — seamlessly let YouTube play!
        playViaYTRef.current(song, audio.currentTime || 0, false);
      } else if (song?.audioUrl) {
        handleTrackFailure(song, "Track unavailable, skipping");
      } else {
        setError(false);
        setLoading(false);
        setIsPlaying(false);
      }
    };
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("playing", onPlaying);
    audio.addEventListener("canplay", onCanPlay);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("error", onErr);
    return () => {
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("playing", onPlaying);
      audio.removeEventListener("canplay", onCanPlay);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("error", onErr);
    };
  }, [handleEnded, handleTrackFailure, resolvePendingAudioSeek, fallbackFromMasterStream]);

  const lastYtRawTimeRef = useRef(0);
  const lastYtSamplePerfRef = useRef(0);

  const getPreciseTime = useCallback((): number => {
    if (engineRef.current === "audio") {
      const a = audioRef.current;
      if (a && audioActiveSongIdRef.current === currentSongRef.current?.id) {
        const raw = a.currentTime || 0;
        const resolved = resolvePendingAudioSeek(raw);
        if (resolved === null) {
          smoothTimeRef.current = pendingStartSecRef.current;
          return pendingStartSecRef.current;
        }
        if (!isPlayingRef.current || a.paused) {
          smoothTimeRef.current = raw;
          return raw;
        }
        if (Math.abs(raw - smoothTimeRef.current) > 1.2) {
          smoothTimeRef.current = raw;
        } else {
          smoothTimeRef.current = Math.max(smoothTimeRef.current, raw);
        }
        return smoothTimeRef.current;
      }
      return progressRef.current || 0;
    }

    if (
      engineRef.current === "yt" &&
      ytReadyRef.current &&
      hasYtPlayer() &&
      ytActiveSongIdRef.current === currentSongRef.current?.id
    ) {
      try {
        const raw = Number(ytRef.current.getCurrentTime()) || 0;
        const now = typeof performance !== "undefined" ? performance.now() : 0;

        // During a recent seek, anchor to seekTarget + elapsed
        if (now < seekLockUntilRef.current) {
          if (Math.abs(raw - seekTargetRef.current) < 0.85 && raw >= seekTargetRef.current) {
            seekLockUntilRef.current = 0;
            smoothTimeRef.current = raw;
          } else {
            const elapsed = isPlayingRef.current
              ? Math.min(0.6, Math.max(0, (now - lastYtSamplePerfRef.current) / 1000))
              : 0;
            const targetTime = seekTargetRef.current + elapsed;
            smoothTimeRef.current = targetTime;
            return targetTime;
          }
        }

        if (Math.abs(raw - lastYtRawTimeRef.current) > 0.001) {
          lastYtRawTimeRef.current = raw;
          lastYtSamplePerfRef.current = now;
        }

        const st = ytRef.current.getPlayerState?.();
        if (st === 1 && isPlayingRef.current && raw > 0.02 && lastYtSamplePerfRef.current > 0) {
          const elapsed = Math.min(0.22, Math.max(0, (now - lastYtSamplePerfRef.current) / 1000));
          const candidate = raw + elapsed;
          if (Math.abs(candidate - smoothTimeRef.current) > 1.2) {
            smoothTimeRef.current = candidate;
          } else {
            // Phase-locked monotonic advance: never step backwards on micro-jitter,
            // and never ratchet more than 220ms ahead of the true YouTube audio sample!
            smoothTimeRef.current = Math.min(raw + 0.22, Math.max(smoothTimeRef.current, candidate));
          }
          return smoothTimeRef.current;
        }

        smoothTimeRef.current = raw;
        return raw;
      } catch {
        return progressRef.current || 0;
      }
    }

    return progressRef.current || 0;
  }, [hasYtPlayer, resolvePendingAudioSeek]);

  // YT & Audio high-frequency progress polling
  useEffect(() => {
    const id = setInterval(() => {
      if (
        engineRef.current === "audio" &&
        audioRef.current &&
        !audioRef.current.paused &&
        audioActiveSongIdRef.current === currentSongRef.current?.id
      ) {
        const resolved = resolvePendingAudioSeek(audioRef.current.currentTime || 0);
        if (resolved !== null) {
          setProgress(resolved);
          if (resolved > 0) setLoading(false);
        }
        return;
      }

      if (
        engineRef.current === "yt" &&
        ytReadyRef.current &&
        hasYtPlayer() &&
        ytActiveSongIdRef.current === currentSongRef.current?.id
      ) {
        try {
          // If user explicitly paused, strictly enforce pause state and NEVER set isPlaying to true!
          if (userExplicitlyPausedRef.current) {
            if (isPlayingRef.current) setIsPlaying(false);
            const curState = ytRef.current.getPlayerState?.();
            if (curState === 1) {
              try {
                ytRef.current.pauseVideo?.();
              } catch {}
            }
            return;
          }

          const st = ytRef.current.getPlayerState();
          if (st === 1) {
            if (loading) setLoading(false);
            if (!isPlayingRef.current) setIsPlaying(true);
            if (
              typeof window !== "undefined" &&
              "mediaSession" in navigator &&
              currentSongRef.current &&
              navigator.mediaSession.metadata?.title !== currentSongRef.current.title &&
              assertMediaSessionRef.current
            ) {
              assertMediaSessionRef.current(currentSongRef.current, true);
            }
            const raw = ytRef.current.getCurrentTime() || 0;
            const now = typeof performance !== "undefined" ? performance.now() : 0;
            if (now < seekLockUntilRef.current) {
              if (Math.abs(raw - seekTargetRef.current) < 0.85 && raw >= seekTargetRef.current) {
                seekLockUntilRef.current = 0;
                lastYtRawTimeRef.current = raw;
                lastYtSamplePerfRef.current = now;
                setProgress(raw);
              } else {
                const elapsed = Math.min(0.6, Math.max(0, (now - lastYtSamplePerfRef.current) / 1000));
                setProgress(seekTargetRef.current + elapsed);
              }
            } else {
              if (Math.abs(raw - lastYtRawTimeRef.current) > 0.001) {
                lastYtRawTimeRef.current = raw;
                lastYtSamplePerfRef.current = now;
              }
              setProgress(raw);
            }
            const d = ytRef.current.getDuration() || 0;
            if (d > 0) setActualDuration(d);
            const officialDur = currentSongRef.current?.duration || 0;
            const effectiveDur = Math.max(officialDur, d);
            if (effectiveDur > 0) {
              setDuration(effectiveDur);
            }
          }
        } catch {}
      }
    }, 60);
    return () => clearInterval(id);
  }, [hasYtPlayer, loading, resolvePendingAudioSeek]);

  // volume sync
  useEffect(() => {
    applyEngineVolume(volume);
  }, [volume, muted, ytReady, applyEngineVolume]);

  useEffect(() => {
    save("av_volume", volume);
  }, [volume]);
  useEffect(() => {
    save("av_muted", muted);
  }, [muted]);
  useEffect(() => {
    save("av_shuffle", shuffle);
  }, [shuffle]);
  useEffect(() => {
    save("av_repeat", repeat);
  }, [repeat]);
  useEffect(
    () => () => {
      if (ytStartTimerRef.current) clearTimeout(ytStartTimerRef.current);
    },
    []
  );
  useEffect(() => {
    save("av_queue", queue);
  }, [queue]);
  useEffect(() => {
    save("av_index", currentIndex);
  }, [currentIndex]);
  useEffect(() => {
    if (isInitialPlayingMount.current) {
      isInitialPlayingMount.current = false;
      return;
    }
    save("av_playing", isPlaying);
  }, [isPlaying]);
  useEffect(() => {
    if (progress > 0 && isPlaying) {
      save("av_progress", Math.floor(progress));
    }
  }, [progress, isPlaying]);

  // Synchronize precise playback progress before tab unload/reload
  useEffect(() => {
    const handleBeforeUnload = () => {
      try {
        save("av_playing", false);
        let currentProgress = progressRef.current;
        if (
          engineRef.current === "audio" &&
          audioRef.current &&
          !isNaN(audioRef.current.currentTime)
        ) {
          currentProgress = audioRef.current.currentTime;
        } else if (
          engineRef.current === "yt" &&
          ytRef.current &&
          typeof ytRef.current.getCurrentTime === "function"
        ) {
          try {
            const ytTime = ytRef.current.getCurrentTime();
            if (typeof ytTime === "number" && ytTime > 0) {
              currentProgress = ytTime;
            }
          } catch {}
        }
        if (currentProgress > 0) {
          save("av_progress", Math.floor(currentProgress));
        }
      } catch {}
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, []);

  const setAutoplay = useCallback((v: boolean) => {
    autoplayRef.current = v;
  }, []);
  const setCrossfade = useCallback((v: boolean) => {
    crossfadeRef.current = !!v;
  }, []);
  const setAudioQuality = useCallback(
    (q: string) => {
      audioQualityRef.current = q || "high";
      applyMasteringProfile(audioQualityRef.current);
      if (ytRef.current && typeof ytRef.current.setPlaybackQuality === "function") {
        const target = q === "low" ? "small" : q === "normal" ? "medium" : "hd1080";
        try {
          ytRef.current.setPlaybackQuality(target);
        } catch {}
      }
    },
    [applyMasteringProfile]
  );

  // Control refs for Media Session action handlers
  const togglePlayRef = useRef(togglePlay);
  const nextRef = useRef(next);
  const prevRef = useRef(prev);
  const seekRef = useRef(seek);

  useEffect(() => {
    togglePlayRef.current = togglePlay;
  }, [togglePlay]);
  useEffect(() => {
    nextRef.current = next;
  }, [next]);
  useEffect(() => {
    prevRef.current = prev;
  }, [prev]);
  useEffect(() => {
    seekRef.current = seek;
  }, [seek]);

  // Clean up any legacy carrier audio if present
  useEffect(() => {
    if (typeof document === "undefined") return;
    const existing = document.getElementById("av-carrier-audio");
    if (existing) {
      try {
        (existing as HTMLAudioElement).pause();
        existing.remove();
      } catch {}
    }
  }, []);

  // 1. Mobile Visibility Watchdog (respects OS & other apps' audio interruptions)
  useEffect(() => {
    if (typeof document === "undefined") return;

    const handleVisibilityChange = () => {
      // Intentionally do not force-play on backgrounding so external apps (TikTok, Instagram, phone calls)
      // can gracefully pause playback when taking audio focus.
      // On foreground wakeup, resume interrupted mobile AudioContext if audio is still actively playing.
      if (
        !document.hidden &&
        isPlayingRef.current &&
        audioContextRef.current &&
        audioContextRef.current.state !== "running"
      ) {
        audioContextRef.current.resume().catch(() => {});
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  // 3. Media Session API for Lock Screen & Notification Center Controls
  const assertMediaSession = useCallback(
    (song: Song | null = currentSongRef.current, playing: boolean = isPlayingRef.current) => {
      if (typeof window === "undefined" || !("mediaSession" in navigator) || !song) return;

      const artworkSrc = song.coverUrl || "/favicon.svg";
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: song.title || "Unknown Title",
          artist: song.artist || "Unknown Artist",
          album: song.album || "Auravibe",
          artwork: [
            { src: artworkSrc, sizes: "96x96", type: "image/jpeg" },
            { src: artworkSrc, sizes: "128x128", type: "image/jpeg" },
            { src: artworkSrc, sizes: "192x192", type: "image/jpeg" },
            { src: artworkSrc, sizes: "256x256", type: "image/jpeg" },
            { src: artworkSrc, sizes: "384x384", type: "image/jpeg" },
            { src: artworkSrc, sizes: "512x512", type: "image/jpeg" },
          ],
        });
      } catch {}

      try {
        navigator.mediaSession.playbackState = playing ? "playing" : "paused";
      } catch {}

      const actions: [MediaSessionAction, MediaSessionActionHandler][] = [
        ["play", () => togglePlayRef.current()],
        ["pause", () => togglePlayRef.current()],
        ["previoustrack", () => prevRef.current()],
        ["nexttrack", () => nextRef.current(false)],
        [
          "seekto",
          (details) => {
            if (details.seekTime != null) {
              seekRef.current(details.seekTime);
            }
          },
        ],
        [
          "seekbackward",
          (details) => {
            const offset = details.seekOffset || 10;
            seekRef.current(Math.max(0, (progressRef.current || 0) - offset));
          },
        ],
        [
          "seekforward",
          (details) => {
            const offset = details.seekOffset || 10;
            seekRef.current(Math.min(durationRef.current || Infinity, (progressRef.current || 0) + offset));
          },
        ],
        [
          "stop",
          () => {
            userExplicitlyPausedRef.current = true;
            setIsPlaying(false);
            try {
              if (engineRef.current === "yt" && ytRef.current) {
                ytRef.current.pauseVideo();
              } else if (audioRef.current) {
                audioRef.current.pause();
              }
            } catch {}
          },
        ],
      ];

      for (const [action, handler] of actions) {
        try {
          navigator.mediaSession.setActionHandler(action, handler);
        } catch {}
      }
    },
    []
  );

  useEffect(() => {
    assertMediaSessionRef.current = assertMediaSession;
    assertMediaSession(currentSong, isPlaying);
  }, [currentSong, isPlaying, assertMediaSession]);

  // Sync Media Session duration and playback position
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !("mediaSession" in navigator) ||
      typeof navigator.mediaSession.setPositionState !== "function"
    ) {
      return;
    }
    if (!currentSong || duration <= 0) return;
    try {
      navigator.mediaSession.setPositionState({
        duration: Math.max(0, duration),
        playbackRate: 1,
        position: Math.min(Math.max(0, progress), duration),
      });
    } catch {}
  }, [currentSong, duration, progress]);

  return (
    <PlayerContext.Provider
      value={{
        audioRef,
        queue,
        currentIndex,
        currentSong,
        isPlaying,
        progress,
        duration,
        actualDuration,
        volume,
        muted,
        shuffle,
        repeat,
        loading,
        error,
        needsPlaybackTap,
        playSong,
        playCollection,
        playIndex,
        togglePlay,
        next,
        prev,
        seek,
        setVolume,
        toggleMute,
        toggleShuffle,
        toggleRepeat,
        addToQueue,
        playNext,
        removeFromQueue,
        reorderQueue,
        clearQueue,
        getPreciseTime,
        setAutoplay,
        setCrossfade,
        setAudioQuality,
      }}
    >
      {children}
    </PlayerContext.Provider>
  );
}

export default PlayerProvider;
