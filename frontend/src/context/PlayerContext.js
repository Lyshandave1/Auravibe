import { createContext, useContext, useState, useEffect, useRef, useCallback } from "react";
import { api, resolveUrl } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { useUI } from "@/context/UIContext";
import { toast } from "sonner";

const PlayerContext = createContext(null);
export const usePlayer = () => useContext(PlayerContext);

// HTML audio can be amplified above its native level. A fast limiter after the
// gain stage preserves the loudness increase while catching only near-0 dB peaks.
// YouTube iframe audio cannot use this graph because it is cross-origin and the
// official API caps its own volume at 100.
const DIRECT_AUDIO_BOOST = 2.25;
const YOUTUBE_RESOLVER_VERSION = 2;
const DIRECT_TRACK_SOURCES = new Set(["upload", "audius", "jamendo", "navidrome"]);

const prefersDirectAudio = (song) => Boolean(
  song?.audioUrl && (song.playbackMode === "direct" || DIRECT_TRACK_SOURCES.has(song.source))
);

export const getPlayableTrackSource = (song) => {
  if (!song) return null;
  if (typeof song.audioUrl === "string" && song.audioUrl.trim()) return "audio";
  if (song.title || song.artist || (Array.isArray(song._ytIds) && song._ytIds.length)) return "yt";
  return null;
};

const load = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* noop */ } };

export function PlayerProvider({ children }) {
  const { user } = useAuth();
  const { promptSignIn } = useUI();
  const { addHistoryEntry } = useData();

  const audioRef = useRef(null);
  if (!audioRef.current && typeof Audio !== "undefined") audioRef.current = new Audio();
  const audioContextRef = useRef(null);
  const audioSourceNodeRef = useRef(null);
  const audioGainNodeRef = useRef(null);
  const audioCompressorRef = useRef(null);
  const audioBoostActiveRef = useRef(false);
  const ytRef = useRef(null);
  const ytReadyRef = useRef(false);
  const engineRef = useRef("yt"); // 'yt' | 'audio'
  const candidatesRef = useRef({ ids: [], idx: 0 });
  const ytAllowsAudioFallbackRef = useRef(true);
  const pendingRef = useRef(null);
  const inFlightYtRef = useRef(new Map());
  const directFallbackRef = useRef(new Set());

  const [queue, setQueue] = useState(() => load("av_queue", []));
  const [currentIndex, setCurrentIndex] = useState(() => load("av_index", -1));
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(() => load("av_progress", 0));
  const [duration, setDuration] = useState(0);
  const [actualDuration, setActualDuration] = useState(0);
  const [volume, setVolumeState] = useState(() => {
    const saved = load("av_volume", 1.0);
    return typeof saved === "number" ? Math.max(0, Math.min(1, saved)) : 1.0;
  });
  const [muted, setMuted] = useState(() => load("av_muted", false));
  const [shuffle, setShuffle] = useState(() => load("av_shuffle", false));
  const [repeat, setRepeat] = useState(() => load("av_repeat", "off"));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [ytReady, setYtReady] = useState(false);
  const [needsPlaybackTap, setNeedsPlaybackTap] = useState(false);
  const autoplayRef = useRef(true);
  const crossfadeRef = useRef(false);
  const audioQualityRef = useRef("high");
  const fadeIntervalRef = useRef(null);
  const isFadingOutRef = useRef(false);
  const resumeTimeRef = useRef(0);
  const isInitialPlayingMount = useRef(true);
  const autoResumedRef = useRef(false);
  const ytStartTimerRef = useRef(null);

  const currentSong = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;
  const currentSongRef = useRef(currentSong);
  currentSongRef.current = currentSong;
  const queueRef = useRef(queue); queueRef.current = queue;
  const currentIndexRef = useRef(currentIndex); currentIndexRef.current = currentIndex;
  const shuffleRef = useRef(shuffle); shuffleRef.current = shuffle;
  const repeatRef = useRef(repeat); repeatRef.current = repeat;
  const volumeRef = useRef(volume); volumeRef.current = volume;
  const mutedRef = useRef(muted); mutedRef.current = muted;
  const lastPrevClickRef = useRef(0);

  const setupAutoplayFallback = useCallback((retryFn) => {
    const onInteract = () => {
      window.removeEventListener("click", onInteract);
      window.removeEventListener("keydown", onInteract);
      window.removeEventListener("touchstart", onInteract);
      if (retryFn) retryFn();
    };
    window.addEventListener("click", onInteract, { once: true });
    window.addEventListener("keydown", onInteract, { once: true });
    window.addEventListener("touchstart", onInteract, { once: true });
  }, []);

  const hasYtPlayer = useCallback(() => {
    return !!(ytRef.current && typeof ytRef.current.getPlayerState === "function" && typeof ytRef.current.loadVideoById === "function");
  }, []);

  const armMobileStartWatchdog = useCallback(() => {
    if (ytStartTimerRef.current) clearTimeout(ytStartTimerRef.current);
    const mobileLike = typeof window !== "undefined" && (
      window.matchMedia?.("(pointer: coarse)")?.matches ||
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
    );
    if (!mobileLike) return;

    ytStartTimerRef.current = setTimeout(() => {
      try {
        const state = ytRef.current?.getPlayerState?.();
        if (engineRef.current === "yt" && [-1, 2, 3, 5].includes(state)) {
          setLoading(false);
          setIsPlaying(false);
          setNeedsPlaybackTap(true);
        }
      } catch { }
    }, 2200);
  }, []);

  const ensureDirectAudioBoost = useCallback(() => {
    const audio = audioRef.current;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!audio || !AudioContextClass) return false;

    try {
      if (!audioContextRef.current) {
        const context = new AudioContextClass();
        const source = context.createMediaElementSource(audio);
        const gain = context.createGain();
        const compressor = context.createDynamicsCompressor();

        compressor.threshold.value = -2;
        compressor.knee.value = 1;
        compressor.ratio.value = 20;
        compressor.attack.value = 0.002;
        compressor.release.value = 0.12;

        source.connect(gain);
        gain.connect(compressor);
        compressor.connect(context.destination);

        audioContextRef.current = context;
        audioSourceNodeRef.current = source;
        audioGainNodeRef.current = gain;
        audioCompressorRef.current = compressor;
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
  }, []);

  // Safe apply volume directly to active engines without triggering fade loops
  const applyEngineVolume = useCallback((vol) => {
    const targetVol = mutedRef.current ? 0 : Math.max(0, Math.min(1, vol));
    if (audioRef.current) {
      try {
        if (audioBoostActiveRef.current && audioGainNodeRef.current) {
          audioRef.current.volume = 1;
          audioGainNodeRef.current.gain.setTargetAtTime(
            targetVol * DIRECT_AUDIO_BOOST,
            audioContextRef.current?.currentTime || 0,
            0.01,
          );
        } else {
          audioRef.current.volume = targetVol;
        }
      } catch { }
    }
    if (ytRef.current && ytReadyRef.current && hasYtPlayer()) {
      try {
        if (mutedRef.current) {
          ytRef.current.mute();
        } else {
          ytRef.current.unMute();
          ytRef.current.setVolume(Math.round(targetVol * 100));
        }
      } catch { }
    }
  }, [hasYtPlayer]);

  // Stop any active fading interval
  const clearFader = useCallback(() => {
    if (fadeIntervalRef.current) {
      clearInterval(fadeIntervalRef.current);
      fadeIntervalRef.current = null;
    }
    isFadingOutRef.current = false;
  }, []);

  // Smooth Fade In (starts from 0 to user's set volume)
  const fadeInCurrentTrack = useCallback((durationMs = 1500) => {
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
  }, [applyEngineVolume, clearFader]);

  // Smooth Fade Out (fades down then invokes callback on complete)
  const fadeOutCurrentTrack = useCallback((onComplete, durationMs = 1200) => {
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
  }, [applyEngineVolume, clearFader]);

  useEffect(() => {
    // Only reset queue if token was completely cleared / logged out
    const token = localStorage.getItem("av_token");
    if (!user && !token) {
      setIsPlaying(false);
      try { audioRef.current && audioRef.current.pause(); } catch { }
      try { ytRef.current && ytRef.current.stopVideo(); } catch { }
      setQueue([]);
      setCurrentIndex(-1);
      setProgress(0);
      save("av_progress", 0);
      save("av_playing", false);
    }
  }, [user]);

  const recordHistory = useCallback((song) => {
    if (!song) return;
    // Check if user disabled Save Listening History in Settings
    const isSaveHistoryEnabled = typeof window !== "undefined" ? (() => {
      try {
        const s = JSON.parse(localStorage.getItem("av_settings_cache") || "{}");
        return s.saveHistory !== false;
      } catch { return true; }
    })() : true;

    if (!isSaveHistoryEnabled) return;

    if (addHistoryEntry) addHistoryEntry(song);
    api.post("/history", song).catch(() => { });
  }, [addHistoryEntry]);
  const loadAndPlayRef = useRef(null);

  // ---- YouTube IFrame setup ----
  useEffect(() => {
    if (window.YT && window.YT.Player) { initYT(); return; }
    const existing = document.getElementById("yt-iframe-api");
    if (!existing) {
      const tag = document.createElement("script");
      tag.id = "yt-iframe-api";
      tag.src = "https://www.youtube.com/iframe_api";
      document.body.appendChild(tag);
    }
    window.onYouTubeIframeAPIReady = initYT;
    // eslint-disable-next-line
  }, []);

  function initYT() {
    if (!window.YT || !window.YT.Player) return;
    if (ytRef.current) return;
    let host = document.getElementById("yt-player");
    if (!host) {
      host = document.createElement("div");
      host.id = "yt-player";
      // Keep element within viewport bounds with minimal opacity so mobile browsers (Android Chrome/iOS Safari) don't throttle or suspend iframe playback
      host.style.cssText = "position:fixed;bottom:0;right:0;width:120px;height:120px;opacity:0.005;pointer-events:none;z-index:-1;overflow:hidden;";
      document.body.appendChild(host);
    }
    ytRef.current = new window.YT.Player("yt-player", {
      host: "https://www.youtube-nocookie.com",
      height: "200", width: "200",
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
          try { ytRef.current.setVolume((mutedRef.current ? 0 : volumeRef.current) * 100); } catch { /* noop */ }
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
        onStateChange: (e) => {
          const st = e.data; // -1 unstarted,0 ended,1 playing,2 paused,3 buffering,5 cued
          if (st === 1) {
            if (ytStartTimerRef.current) clearTimeout(ytStartTimerRef.current);
            setNeedsPlaybackTap(false);
            consecutiveFailuresRef.current = 0;
            setLoading(false);

            // Duration mismatch guard: if the YouTube video duration is wildly different
            // from the song's expected duration (from iTunes), it's likely a wrong version.
            // Skip to next candidate to avoid playing covers, live versions, or compilations.
            try {
              const ytDur = ytRef.current.getDuration ? ytRef.current.getDuration() : 0;
              const song = currentSongRef.current;
              const expectedDur = song?.duration ? Math.round(song.duration) : 0;
              if (expectedDur > 0 && ytDur > 0 && Math.abs(ytDur - expectedDur) > 30) {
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
                // All candidates have wrong duration — fall back to preview
                if (song && song.audioUrl && ytAllowsAudioFallbackRef.current) {
                  if (song.source !== "upload") {
                    toast.info("Playing preview — correct version unavailable on this device");
                  }
                  try { ytRef.current.stopVideo(); } catch { }
                  playViaAudio(song, resumeTimeRef.current || 0);
                  return;
                }
              }
            } catch { /* ignore duration check errors */ }

            setIsPlaying(true);
            // Ensure full target volume is applied directly on playback start
            try {
              if (mutedRef.current) {
                ytRef.current.mute();
              } else {
                ytRef.current.unMute();
                ytRef.current.setVolume(Math.round((volumeRef.current || 1) * 100));
              }
            } catch { /* noop */ }
            // Secondary check after 100ms in case YouTube internal player re-initialized volume
            setTimeout(() => {
              try {
                if (!mutedRef.current && ytRef.current) {
                  ytRef.current.unMute();
                  ytRef.current.setVolume(Math.round((volumeRef.current || 1) * 100));
                }
              } catch { }
            }, 100);
            if (resumeTimeRef.current > 0) {
              const target = resumeTimeRef.current;
              resumeTimeRef.current = 0;
              try { ytRef.current.seekTo(target, true); } catch { }
            }
          } else if (st === 2) setIsPlaying(false);
          else if (st === 3) setLoading(true);
          else if (st === 0) handleEnded();
        },
        onError: (err) => {
          if (!hasYtPlayer()) return;
          const c = candidatesRef.current;
          const errorCode = Number(err?.data || 0);
          const failedVideoId = c?.ids?.[c.idx] || "unknown";
          console.warn(`[AuraVibe] YouTube candidate ${failedVideoId} failed with code ${errorCode || "unknown"}`);
          // Try next candidate video ID from YouTube if current one fails, is restricted, or throttled on mobile
          if (c && c.ids && c.idx < c.ids.length - 1) {
            c.idx += 1;
            try {
              ytRef.current.loadVideoById({
                videoId: c.ids[c.idx],
                startSeconds: resumeTimeRef.current || 0,
              });
              armMobileStartWatchdog();
              return;
            } catch { /* try next */ }
          }
          // Fall back to audioUrl (iTunes preview or upload) when all YouTube candidates fail on mobile
          const song = currentSongRef.current;
          if (song && song.audioUrl && ytAllowsAudioFallbackRef.current) {
            if (song.source !== "upload") {
              const restricted = [101, 150, 153].includes(errorCode);
              const youtubeId = c?.ids?.[0];
              toast.warning(
                restricted ? "Publisher blocked embedded playback" : "Full track unavailable on this device",
                {
                  description: "Playing the available 30-second preview instead.",
                  action: youtubeId ? {
                    label: "Open YouTube",
                    onClick: () => window.open(`https://www.youtube.com/watch?v=${youtubeId}`, "_blank", "noopener,noreferrer"),
                  } : undefined,
                },
              );
            }
            playViaAudio(song, resumeTimeRef.current || 0);
          } else {
            handleTrackFailure(song, null);
          }
        },
      },
    });
  }

  const fetchYtIds = useCallback(async (song) => {
    if (!song) return [];
    if (
      song._ytResolverVersion === YOUTUBE_RESOLVER_VERSION &&
      Array.isArray(song._ytIds) &&
      song._ytIds.length
    ) return song._ytIds;
    const songKey = `${(song.artist || "").toLowerCase().trim()}|${(song.title || "").toLowerCase().trim()}`;
    if (inFlightYtRef.current.has(songKey)) {
      return inFlightYtRef.current.get(songKey);
    }
    const fetchPromise = (async () => {
      try {
        const r = await api.get("/music/youtube", {
          params: {
            title: song.title,
            artist: song.artist,
            duration: song.duration ? Math.round(song.duration) : 0,
          },
        });
        const ids = r.data.ids || [];
        song._ytIds = ids;
        song._ytResolverVersion = YOUTUBE_RESOLVER_VERSION;
        return ids;
      } catch {
        return [];
      } finally {
        inFlightYtRef.current.delete(songKey);
      }
    })();
    inFlightYtRef.current.set(songKey, fetchPromise);
    return fetchPromise;
  }, []);

  const consecutiveFailuresRef = useRef(0);

  const handleTrackFailure = useCallback((song, message = null) => {
    setLoading(false);
    setIsPlaying(false);
    setError(false);
    if (message) toast.warning(message);

    consecutiveFailuresRef.current += 1;
    // Prevent runaway loop if consecutive tracks fail to load on mobile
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
  }, [currentIndex, queue]);

  const playViaAudio = useCallback((song, startSeconds = 0) => {
    if (!song || !song.audioUrl) {
      handleTrackFailure(song, "Track unavailable, skipping");
      return;
    }
    const startSec = Math.max(0, Number(startSeconds) || 0);
    const audio = audioRef.current;
    if (ytStartTimerRef.current) clearTimeout(ytStartTimerRef.current);
    setNeedsPlaybackTap(false);
    engineRef.current = "audio";
    try { if (ytRef.current) ytRef.current.stopVideo(); } catch { /* noop */ }
    // Provider streams are proxied through AuraVibe for stable CORS/range support.
    // User uploads need credentials so their session cookie is preserved.
    audio.crossOrigin = song.source === "upload" ? "use-credentials" : "anonymous";
    ensureDirectAudioBoost();
    audio.src = resolveUrl(song.audioUrl);
    applyEngineVolume(crossfadeRef.current ? 0 : volumeRef.current);
    audio.load();
    if (startSec > 0) {
      const applyTime = () => {
        try { audio.currentTime = startSec; } catch { }
      };
      audio.addEventListener("loadedmetadata", applyTime, { once: true });
      audio.addEventListener("canplay", applyTime, { once: true });
      audio.addEventListener("playing", applyTime, { once: true });
    }
    const p = audio.play();
    if (p && p.catch) {
      p.catch((err) => {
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
              if (startSec > 0) audio.currentTime = startSec;
              const playPromise = audio.play();
              if (playPromise && playPromise.catch) playPromise.catch(() => {});
            } catch { }
          });
        } else {
          handleTrackFailure(song, "Track unavailable, skipping");
        }
      });
    } else {
      fadeInCurrentTrack();
    }
  }, [handleTrackFailure, fadeInCurrentTrack, setupAutoplayFallback, ensureDirectAudioBoost, applyEngineVolume]);

  const activePlayIdRef = useRef(0);
  const playViaYTRef = useRef(null);

  const playViaYT = useCallback(async (song, startSeconds = 0, allowAudioFallback = true) => {
    const playId = ++activePlayIdRef.current;
    const startSec = Math.max(0, Number(startSeconds) || 0);
    resumeTimeRef.current = startSec;
    ytAllowsAudioFallbackRef.current = allowAudioFallback;
    setNeedsPlaybackTap(false);
    setError(false); setLoading(true); setProgress(startSec); setDuration(0);
    try { audioRef.current && audioRef.current.pause(); } catch { /* noop */ }

    const ids = await fetchYtIds(song);
    // If user already clicked next again while fetching, ignore this stale response
    if (activePlayIdRef.current !== playId) return;

    if (!ids || !ids.length) {
      if (allowAudioFallback && song.audioUrl) { playViaAudio(song, startSec); return; }
      handleTrackFailure(song, null);
      return;
    }
    engineRef.current = "yt";
    candidatesRef.current = { ids, idx: 0 };
    if (!ytReadyRef.current || !hasYtPlayer()) {
      pendingRef.current = { song, startSeconds: startSec, allowAudioFallback };
      return;
    }
    try {
      const q = audioQualityRef.current;
      const targetQuality = q === "low" ? "small" : q === "normal" ? "medium" : "highres";
      if (typeof ytRef.current.setPlaybackQuality === "function") {
        ytRef.current.setPlaybackQuality(targetQuality);
      }
      applyEngineVolume(crossfadeRef.current ? 0 : volumeRef.current);
      ytRef.current.loadVideoById({
        videoId: ids[0],
        startSeconds: startSec
      });
      armMobileStartWatchdog();
      if (startSec > 0) {
        try { ytRef.current.seekTo(startSec, true); } catch { }
      }
      fadeInCurrentTrack();
    } catch {
      if (ids.length > 1) {
        candidatesRef.current.idx = 1;
        try {
          ytRef.current.loadVideoById({ videoId: ids[1], startSeconds: startSec });
          armMobileStartWatchdog();
          if (startSec > 0) ytRef.current.seekTo(startSec, true);
          fadeInCurrentTrack();
        } catch { }
      } else if (allowAudioFallback && song.audioUrl) {
        playViaAudio(song, startSec);
      } else {
        handleTrackFailure(song, null);
      }
    }
  }, [fetchYtIds, handleTrackFailure, hasYtPlayer, playViaAudio, applyEngineVolume, fadeInCurrentTrack, armMobileStartWatchdog]);

  useEffect(() => {
    playViaYTRef.current = playViaYT;
  }, [playViaYT]);

  const loadAndPlay = useCallback((song, startSeconds = 0) => {
    if (!user) {
      promptSignIn();
      return;
    }
    if (!song) return;
    const playableSource = getPlayableTrackSource(song);
    if (!playableSource) {
      handleTrackFailure(song, null);
      return;
    }
    const startSec = Math.max(0, Number(startSeconds) || 0);
    directFallbackRef.current.delete(song.id);
    setError(false); setLoading(true); setProgress(startSec);
    if (prefersDirectAudio(song)) {
      setDuration(song.duration || 0);
      playViaAudio(song, startSec);
    } else {
      playViaYT(song, startSec);
    }
  }, [user, promptSignIn, handleTrackFailure, playViaAudio, playViaYT]);

  // Safely record history in background effect when current song changes.
  const currentSongId = currentSong?.id;
  useEffect(() => {
    const song = currentSongRef.current;
    if (song && user && isPlaying) {
      recordHistory(song);
    }
  }, [currentSongId, user, isPlaying, recordHistory]);

  // Pre-fetch YouTube IDs for upcoming tracks in queue for instant skipping
  useEffect(() => {
    if (currentIndex < 0 || !queue.length) return;
    const upcoming = [
      queue[currentIndex + 1],
      queue[currentIndex + 2],
      queue[currentIndex + 3],
    ].filter(Boolean);

    upcoming.forEach((s) => {
      if (s && !s._ytIds && s.title && s.artist && !prefersDirectAudio(s)) {
        fetchYtIds(s).catch(() => {});
      }
    });
  }, [currentIndex, queue, fetchYtIds]);

  useEffect(() => {
    loadAndPlayRef.current = loadAndPlay;
  }, [loadAndPlay]);

  // Auto-resume playback on page reload/refresh if it was playing before
  useEffect(() => {
    const token = localStorage.getItem("av_token");
    const wasPlaying = load("av_playing", false);
    const savedProgress = load("av_progress", 0);

    if (wasPlaying && (user || token) && !autoResumedRef.current) {
      autoResumedRef.current = true;
      const initialQueue = load("av_queue", []);
      const initialIndex = load("av_index", -1);
      if (initialIndex >= 0 && initialIndex < initialQueue.length) {
        const songToPlay = initialQueue[initialIndex];
        if (songToPlay) {
          if (prefersDirectAudio(songToPlay)) {
            playViaAudio(songToPlay, savedProgress);
          } else {
            playViaYT(songToPlay, savedProgress);
          }

          // Fallback in case browser autoplay policy blocks un-interacted play
          setupAutoplayFallback(() => {
            if (engineRef.current === "yt" && ytRef.current && typeof ytRef.current.playVideo === "function") {
              try {
                if (savedProgress > 0 && typeof ytRef.current.seekTo === "function") {
                  ytRef.current.seekTo(savedProgress, true);
                }
                ytRef.current.playVideo();
              } catch { }
            } else if (audioRef.current && audioRef.current.paused) {
              try {
                if (savedProgress > 0) audioRef.current.currentTime = savedProgress;
                const playPromise = audioRef.current.play();
                if (playPromise && playPromise.catch) playPromise.catch(() => {});
              } catch { }
            }
          });
        }
      }
    }
  }, [user, playViaAudio, playViaYT, setupAutoplayFallback]);

  // ---- transport ----
  const playSong = useCallback((song, list = null, index = null) => {
    if (!user) { promptSignIn(); return; }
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
      // Auto-populate upcoming queue in background so Skip Forward has next tracks
      if (song.artist) {
        api.get("/music/search", { params: { q: song.artist, limit: 15 } })
          .then((res) => {
            const results = res.data?.songs || res.data?.results || [];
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
  }, [loadAndPlay, user, promptSignIn]);

  const playCollection = useCallback((list, startIndex = 0, doShuffle = false) => {
    if (!user) { promptSignIn(); return; }
    if (!list || !list.length) return;
    let finalList = [...list], idx = startIndex;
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
  }, [loadAndPlay, user, promptSignIn]);

  const togglePlay = useCallback(() => {
    if (!user) { promptSignIn(); return; }
    if (!currentSong) return;
    if (engineRef.current === "yt") {
      const yt = ytRef.current;
      if (!yt || typeof yt.getPlayerState !== "function" || !ytReadyRef.current) {
        loadAndPlay(currentSong, progress);
        return;
      }
      try {
        const st = yt.getPlayerState();
        if (st === 1) {
          setIsPlaying(false);
          yt.pauseVideo();
        } else if (st === -1 || st === 2 || st === 3 || st === 5) {
          // Mobile browsers require this second explicit tap when the async
          // resolver finishes after the original user-activation window.
          setNeedsPlaybackTap(false);
          setLoading(true);
          setIsPlaying(true);
          yt.playVideo();
          armMobileStartWatchdog();
          fadeInCurrentTrack(800);
        } else {
          loadAndPlay(currentSong, progress);
        }
      } catch {
        loadAndPlay(currentSong, progress);
      }
    } else {
      const audio = audioRef.current;
      if (!audio || !audio.src) {
        loadAndPlay(currentSong, progress);
      } else if (audio.paused) {
        setIsPlaying(true);
        setNeedsPlaybackTap(false);
        if (audioContextRef.current?.state === "suspended") {
          audioContextRef.current.resume().catch(() => {});
        }
        audio.play().then(() => fadeInCurrentTrack(800)).catch(() => {
          setIsPlaying(false);
          setNeedsPlaybackTap(true);
          setError(true);
        });
      } else {
        setIsPlaying(false);
        audio.pause();
      }
    }
  }, [user, promptSignIn, currentSong, progress, loadAndPlay, fadeInCurrentTrack, armMobileStartWatchdog]);

  const playIndex = useCallback((idx) => {
    if (!user) { promptSignIn(); return; }
    const q = queueRef.current;
    if (idx < 0 || idx >= q.length) return;
    setCurrentIndex(idx);
    loadAndPlay(q[idx]);
  }, [user, promptSignIn, loadAndPlay]);

  const next = useCallback(async (auto = false) => {
    const q = queueRef.current;
    const idx = currentIndexRef.current;
    if (!q.length) return;

    let n;
    if (shuffleRef.current && q.length > 2) {
      const candidates = q.map((_, i) => i).filter((i) => i !== idx);
      n = candidates[Math.floor(Math.random() * candidates.length)];
    } else {
      n = idx + 1;
    }

    if (n >= q.length) {
      if (auto && repeatRef.current !== "all") {
        setIsPlaying(false);
        return;
      }
      // If single song in queue and manual click, dynamically fetch artist songs
      if (q.length === 1 && !auto && q[0]?.artist) {
        try {
          const res = await api.get("/music/search", { params: { q: q[0].artist, limit: 15 } });
          const results = res.data?.songs || res.data?.results || [];
          const moreSongs = results.filter((s) => s && s.id !== q[0].id);
          if (moreSongs.length > 0) {
            const newQ = [q[0], ...moreSongs];
            setQueue(newQ);
            setCurrentIndex(1);
            loadAndPlay(moreSongs[0]);
            return;
          }
        } catch { }
      }
      n = 0; // Loop to start
    }

    const playNextTrack = () => {
      setCurrentIndex(n);
      loadAndPlay(q[n]);
    };

    if (auto && crossfadeRef.current) {
      fadeOutCurrentTrack(() => {
        playNextTrack();
      }, 800);
    } else {
      playNextTrack();
    }
  }, [loadAndPlay, fadeOutCurrentTrack]);

  const prev = useCallback(() => {
    const q = queueRef.current;
    const idx = currentIndexRef.current;
    if (!q.length) return;

    let p;
    if (shuffleRef.current && q.length > 2) {
      const candidates = q.map((_, i) => i).filter((i) => i !== idx);
      p = candidates[Math.floor(Math.random() * candidates.length)];
    } else {
      p = idx - 1;
      if (p < 0) p = q.length - 1; // Wrap to last song
    }

    setCurrentIndex(p);
    loadAndPlay(q[p]);
  }, [loadAndPlay]);

  const seek = useCallback((time) => {
    if (engineRef.current === "yt") {
      const yt = ytRef.current;
      if (yt && typeof yt.seekTo === "function") { yt.seekTo(time, true); setProgress(time); }
    } else {
      const a = audioRef.current; if (a && !isNaN(a.duration)) { a.currentTime = time; setProgress(time); }
    }
  }, []);

  const setVolume = useCallback((v) => { setVolumeState(v); if (v > 0 && muted) setMuted(false); }, [muted]);
  const toggleMute = useCallback(() => setMuted((m) => !m), []);
  const toggleShuffle = useCallback(() => {
    setShuffle((s) => !s);
  }, []);
  const toggleRepeat = useCallback(() => {
    setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off"));
  }, []);

  const handleEnded = useCallback(() => {
    if (repeatRef.current === "one") {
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
      return;
    }
    if (!autoplayRef.current) { setIsPlaying(false); return; }
    next(true);
  }, [next]);

  const addToQueue = useCallback((song) => {
    if (!user) { promptSignIn(); return; }
    setQueue((q) => (q.some((s) => s.id === song.id) ? q : [...q, song]));
    toast.success("Added to queue", { description: song.title });
  }, [user, promptSignIn]);

  const playNext = useCallback((song) => {
    if (!user) { promptSignIn(); return; }
    setQueue((q) => {
      const filtered = q.filter((s) => s.id !== song.id);
      const at = currentIndex + 1;
      return [...filtered.slice(0, at), song, ...filtered.slice(at)];
    });
    toast.success("Playing next", { description: song.title });
  }, [currentIndex, user, promptSignIn]);

  const removeFromQueue = useCallback((index) => {
    setQueue((q) => q.filter((_, i) => i !== index));
    setCurrentIndex((idx) => (index < idx ? idx - 1 : idx));
  }, []);

  const reorderQueue = useCallback((from, to) => {
    setQueue((q) => { const a = [...q]; const [m] = a.splice(from, 1); a.splice(to, 0, m); return a; });
  }, []);

  const clearQueue = useCallback(() => {
    try { if (engineRef.current === "yt") ytRef.current?.stopVideo(); else audioRef.current?.pause(); } catch { /* noop */ }
    if (ytStartTimerRef.current) clearTimeout(ytStartTimerRef.current);
    setNeedsPlaybackTap(false);
    setQueue([]); setCurrentIndex(-1); setIsPlaying(false); setProgress(0);
    save("av_progress", 0);
    save("av_playing", false);
  }, []);

  // HTML5 audio events
  useEffect(() => {
    const audio = audioRef.current; if (!audio) return;
    const onTime = () => { if (engineRef.current === "audio") setProgress(audio.currentTime); };
    const onMeta = () => { if (engineRef.current === "audio") { setDuration(audio.duration || 0); setLoading(false); } };
    const onPlay = () => {
      if (engineRef.current === "audio") {
        consecutiveFailuresRef.current = 0;
        setNeedsPlaybackTap(false);
        setLoading(false);
        setIsPlaying(true);
      }
    };
    const onPause = () => { if (engineRef.current === "audio") setIsPlaying(false); };
    const onEnded = () => { if (engineRef.current === "audio") handleEnded(); };
    const onErr = () => {
      if (engineRef.current !== "audio") return;
      const song = currentSongRef.current;
      if (song && prefersDirectAudio(song) && !directFallbackRef.current.has(song.id)) {
        directFallbackRef.current.add(song.id);
        toast.warning("Direct stream unavailable. Trying an alternate source.");
        playViaYTRef.current?.(song, audio.currentTime || 0, false);
      } else if (song?.audioUrl) {
        handleTrackFailure(song, "Track unavailable, skipping");
      } else {
        setError(false); setLoading(false); setIsPlaying(false);
      }
    };
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("error", onErr);
    return () => {
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("error", onErr);
    };
  }, [handleEnded, handleTrackFailure]);

  // YT progress polling
  useEffect(() => {
    const id = setInterval(() => {
      if (engineRef.current === "yt" && ytReadyRef.current && hasYtPlayer()) {
        try {
          const st = ytRef.current.getPlayerState();
          if (st === 1) {
            setProgress(ytRef.current.getCurrentTime() || 0);
            const d = ytRef.current.getDuration() || 0;
            if (d > 0) setActualDuration(d);
            const officialDur = currentSongRef.current?.duration || 0;
            if (officialDur > 0) {
              setDuration(officialDur);
            } else if (d > 0) {
              setDuration(d);
            }
          }
        } catch { /* noop */ }
      }
    }, 100);
    return () => clearInterval(id);
  }, [hasYtPlayer]);

  // volume sync
  useEffect(() => {
    applyEngineVolume(volume);
  }, [volume, muted, ytReady, applyEngineVolume]);

  useEffect(() => { save("av_volume", volume); }, [volume]);
  useEffect(() => { save("av_muted", muted); }, [muted]);
  useEffect(() => { save("av_shuffle", shuffle); }, [shuffle]);
  useEffect(() => { save("av_repeat", repeat); }, [repeat]);
  useEffect(() => () => {
    if (ytStartTimerRef.current) clearTimeout(ytStartTimerRef.current);
  }, []);
  useEffect(() => { save("av_queue", queue); }, [queue]);
  useEffect(() => { save("av_index", currentIndex); }, [currentIndex]);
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

  const setAutoplay = useCallback((v) => { autoplayRef.current = v; }, []);
  const setCrossfade = useCallback((v) => { crossfadeRef.current = !!v; }, []);
  const setAudioQuality = useCallback((q) => {
    audioQualityRef.current = q || "high";
    if (ytRef.current && typeof ytRef.current.setPlaybackQuality === "function") {
      const target = q === "low" ? "small" : q === "normal" ? "medium" : "highres";
      try { ytRef.current.setPlaybackQuality(target); } catch { }
    }
  }, []);

  return (
    <PlayerContext.Provider value={{
      audioRef, queue, currentIndex, currentSong, isPlaying, progress, duration, actualDuration,
      volume, muted, shuffle, repeat, loading, error, needsPlaybackTap,
      playSong, playCollection, playIndex, togglePlay, next, prev, seek,
      setVolume, toggleMute, toggleShuffle, toggleRepeat,
      addToQueue, playNext, removeFromQueue, reorderQueue, clearQueue,
      setAutoplay, setCrossfade, setAudioQuality,
    }}>
      {children}
    </PlayerContext.Provider>
  );
}
