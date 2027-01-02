import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Platform } from "react-native";
import {
  requestNotificationPermissionsAsync,
  setAudioModeAsync,
  useAudioPlaylist,
  useAudioPlaylistStatus,
} from "expo-audio";
import { api, API_URL, resolveUrl } from "@/lib/api";
import { LyricsResponse, Song, SyncedLyricLine } from "@/types/api";
import { emitCloseSongSheet, emitOpenSongSheet, SongSheetOptions } from "@/lib/song-sheet-bus";
import { useData } from "./data-context";

const STREAM_ENGINE_VERSION = "4";
const DIRECT_TRACK_SOURCES = new Set(["upload", "audius", "jamendo", "navidrome"]);

function buildMasterStreamUrl(song: Song, videoId = "cloudmaster"): string {
  const params = new URLSearchParams();
  params.set("v", STREAM_ENGINE_VERSION);
  if (song.title) params.set("title", song.title);
  if (song.artist) params.set("artist", song.artist);
  if (song.album) params.set("album", song.album);
  if (song.duration) params.set("duration", String(Math.round(song.duration)));
  return `${API_URL}/music/stream/${encodeURIComponent(videoId)}?${params.toString()}`;
}

function isDirectTrack(song: Song): boolean {
  return Boolean(
    song.audioUrl &&
      song.source !== "itunes" &&
      (song.playbackMode === "direct" || (song.source && DIRECT_TRACK_SOURCES.has(song.source)))
  );
}

const PREWARM_TTL_MS = 15 * 60 * 1000;
const prewarmedMap = new Map<string, number>();

export function prewarmTracks(songs: Song[], limit = 8) {
  if (!songs || songs.length === 0) return;
  const now = Date.now();
  const fresh: { title: string; artist: string; album: string; duration: number }[] = [];

  for (const s of songs) {
    if (!s?.title || !s?.artist || isDirectTrack(s)) continue;
    const key = `${s.title.toLowerCase().trim()}::${s.artist.toLowerCase().trim()}`;
    const prev = prewarmedMap.get(key);
    if (prev && now - prev < PREWARM_TTL_MS) continue;
    prewarmedMap.set(key, now);
    fresh.push({
      title: s.title,
      artist: s.artist,
      album: s.album || "",
      duration: Math.round(s.duration || 0),
    });
    if (fresh.length >= limit) break;
  }

  while (prewarmedMap.size > 200) {
    const oldest = prewarmedMap.keys().next().value;
    if (!oldest) break;
    prewarmedMap.delete(oldest);
  }

  if (fresh.length === 0) return;
  api.post("/music/prewarm", { tracks: fresh }).catch(() => {});
}

const LOCK_SCREEN_OPTIONS = {
  showNextTrack: true,
  showPreviousTrack: true,
  showSeekForward: false,
  showSeekBackward: false,
  isLiveStream: false,
} as const;

interface PlayerContextValue {
  queue: Song[];
  currentIndex: number;
  currentSong: Song | null;
  isPlaying: boolean;
  isBuffering: boolean;
  durationSec: number;
  shuffle: boolean;
  repeat: "off" | "all" | "one";
  nowPlayingOpen: boolean;
  actionSong: Song | null;
  lyrics: SyncedLyricLine[];
  plainLyrics: string;
  lrcDuration: number;
  lyricsLoading: boolean;
  getPreciseTime: () => number;
  setNowPlayingOpen: (open: boolean) => void;
  openActionSheet: (song: Song, options?: SongSheetOptions) => void;
  closeActionSheet: () => void;
  playSong: (song: Song, newQueue?: Song[]) => Promise<void>;
  togglePlayPause: () => Promise<void>;
  nextSong: () => Promise<void>;
  prevSong: () => Promise<void>;
  seekTo: (sec: number) => Promise<void>;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  addToQueue: (song: Song, playNext?: boolean) => void;
}

interface PlayerProgressValue {
  positionSec: number;
  durationSec: number;
}

const PlayerContext = createContext<PlayerContextValue>({
  queue: [],
  currentIndex: -1,
  currentSong: null,
  isPlaying: false,
  isBuffering: false,
  durationSec: 0,
  shuffle: false,
  repeat: "off",
  nowPlayingOpen: false,
  actionSong: null,
  lyrics: [],
  plainLyrics: "",
  lrcDuration: 0,
  lyricsLoading: false,
  getPreciseTime: () => 0,
  setNowPlayingOpen: () => {},
  openActionSheet: () => {},
  closeActionSheet: () => {},
  playSong: async () => {},
  togglePlayPause: async () => {},
  nextSong: async () => {},
  prevSong: async () => {},
  seekTo: async () => {},
  toggleShuffle: () => {},
  cycleRepeat: () => {},
  addToQueue: () => {},
});

const PlayerProgressContext = createContext<PlayerProgressValue>({
  positionSec: 0,
  durationSec: 0,
});

export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const { recordPlay } = useData();
  // Native ExoPlayer AudioPlaylist:
  // 1) Sets supportsNextTrack = true & supportsPreviousTrack = true so Lock Screen & Control Center
  //    render BRIGHT, ENABLED |< Previous and >| Next buttons (never dimmed, never 10s skip icons).
  // 2) Holds the entire queue natively inside Android MediaSessionService so playback continues
  //    seamlessly from track to track even when the phone is locked or screen is off!
  const playlist = useAudioPlaylist({
    sources: [],
    updateInterval: 200,
    loop: "all",
  });
  const status = useAudioPlaylistStatus(playlist);

  const playReqRef = useRef(0);
  const lockScreenActiveRef = useRef(false);
  const positionRef = useRef(0);
  const fallbackAttemptedRef = useRef<string | null>(null);
  const resolvedIdCacheRef = useRef<Map<string, string>>(new Map());
  const pendingSeekRef = useRef<{ sec: number; at: number; until: number } | null>(null);
  const [optimisticSeek, setOptimisticSeek] = useState<{ sec: number; at: number; until: number } | null>(null);

  const [queue, setQueue] = useState<Song[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<"off" | "all" | "one">("off");
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [optimisticPlaying, setOptimisticPlaying] = useState<boolean | null>(null);
  const optimisticPlayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setOptimisticPlayState = useCallback((next: boolean | null) => {
    if (optimisticPlayTimerRef.current) {
      clearTimeout(optimisticPlayTimerRef.current);
      optimisticPlayTimerRef.current = null;
    }
    setOptimisticPlaying(next);
    if (next !== null) {
      optimisticPlayTimerRef.current = setTimeout(() => {
        setOptimisticPlaying(null);
        optimisticPlayTimerRef.current = null;
      }, 2200);
    }
  }, []);

  const queueRef = useRef<Song[]>([]);
  const currentIndexRef = useRef(-1);
  const shuffleRef = useRef(false);
  const loadedQueueSigRef = useRef("");
  const suppressTrackChangeRef = useRef(false);

  queueRef.current = queue;
  currentIndexRef.current = currentIndex;
  shuffleRef.current = shuffle;

  const [lyrics, setLyrics] = useState<SyncedLyricLine[]>([]);
  const [plainLyrics, setPlainLyrics] = useState("");
  const [lrcDuration, setLrcDuration] = useState(0);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const lastFetchedDurRef = useRef(0);
  const lyricsCacheRef = useRef<Map<string, LyricsResponse>>(new Map());

  const currentSong = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;
  const nativePlaying = Boolean(status?.playing);
  const isPlaying = optimisticPlaying !== null ? optimisticPlaying : nativePlaying;
  const isBuffering = Boolean(status?.isBuffering) && !isPlaying && optimisticPlaying === null;

  useEffect(() => {
    if (optimisticPlaying !== null && nativePlaying === optimisticPlaying) {
      setOptimisticPlayState(null);
    }
  }, [nativePlaying, optimisticPlaying, setOptimisticPlayState]);

  useEffect(() => {
    return () => {
      if (optimisticPlayTimerRef.current) {
        clearTimeout(optimisticPlayTimerRef.current);
      }
    };
  }, []);

  // Respect optimistic seek position until ExoPlayer catches up so progress bar NEVER snaps back
  const rawPos = Number(status?.currentTime || 0);
  const nowMs = Date.now();
  const activeSeek = optimisticSeek || pendingSeekRef.current;
  const seekSettled =
    !!activeSeek &&
    ((nowMs - activeSeek.at >= 220 && Math.abs(rawPos - activeSeek.sec) < 0.75) ||
      nowMs >= activeSeek.until);
  const positionSec = activeSeek && !seekSettled ? activeSeek.sec : rawPos;
  const durationSec = Number(status?.duration || currentSong?.duration || 0);
  positionRef.current = positionSec;

  const resolveTrackUri = useCallback((song: Song): string => {
    if (isDirectTrack(song)) {
      return resolveUrl(song.audioUrl);
    }
    const cachedVid = resolvedIdCacheRef.current.get(String(song.id)) || "cloudmaster";
    return buildMasterStreamUrl(song, cachedVid);
  }, []);

  const syncLockScreen = useCallback(
    (song: Song, forceActivate = false) => {
      const metadata = {
        title: song.title,
        artist: song.artist,
        albumTitle: song.album || "Auravibe",
        artworkUrl: resolveUrl(song.coverUrl) || undefined,
      };
      try {
        if (!lockScreenActiveRef.current || forceActivate) {
          playlist.setActiveForLockScreen(true, metadata, LOCK_SCREEN_OPTIONS);
          lockScreenActiveRef.current = true;
        } else {
          playlist.updateLockScreenMetadata(metadata);
        }
      } catch {}
    },
    [playlist]
  );

  useEffect(() => {
    if (!optimisticSeek) return;
    if (seekSettled) {
      pendingSeekRef.current = null;
      setOptimisticSeek(null);
      return;
    }
    const remainingMs = Math.max(80, optimisticSeek.until - Date.now());
    const t = setTimeout(() => {
      pendingSeekRef.current = null;
      setOptimisticSeek(null);
    }, remainingMs);
    return () => clearTimeout(t);
  }, [optimisticSeek, seekSettled, rawPos]);

  useEffect(() => {
    pendingSeekRef.current = null;
    setOptimisticSeek(null);
  }, [currentSong?.id]);

  // Persistent background audio session + Android 13+ notification permission for Lock Screen widget
  useEffect(() => {
    setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: "doNotMixPersistent",
    }).catch(() => {});
    if (Platform.OS === "android") {
      requestNotificationPermissionsAsync().catch(() => {});
    }
  }, []);

  // Sync native ExoPlayer repeat mode with UI repeat state
  // Keep "all" when repeat is "off" so |< Previous and >| Next stay bright/enabled on every track
  // and playback continues seamlessly through the queue when the phone is locked!
  useEffect(() => {
    try {
      playlist.loop = repeat === "one" ? "single" : "all";
    } catch {}
  }, [playlist, repeat]);

  const tryFallbackStreamRef = useRef<((song: Song, idx: number, reqId: number) => void) | null>(null);

  // Native ExoPlayer trackChanged listener: fires automatically when the user taps |< or >| on the
  // Lock Screen / Control Center OR when ExoPlayer auto-advances to the next track while locked!
  useEffect(() => {
    const sub = playlist.addListener("trackChanged", (ev) => {
      if (suppressTrackChangeRef.current) return;
      const list = queueRef.current;
      const idx = ev?.currentIndex;
      if (typeof idx !== "number" || idx < 0 || idx >= list.length) return;
      const nextTrack = list[idx];
      if (!nextTrack) return;

      setCurrentIndex(idx);
      syncLockScreen(nextTrack, false);
      fallbackAttemptedRef.current = null;
      pendingSeekRef.current = null;
      setOptimisticSeek(null);

      const reqId = ++playReqRef.current;
      setTimeout(() => {
        if (reqId === playReqRef.current) {
          recordPlay(nextTrack);
        }
      }, 350);

      // Fast fallback watchdog (4.5s) if Lock Screen Next/Prev or auto-next stalls on a stream
      if (!isDirectTrack(nextTrack)) {
        setTimeout(() => {
          if (reqId !== playReqRef.current) return;
          if (!playlist.playing && Number(playlist.currentTime || 0) < 0.2) {
            tryFallbackStreamRef.current?.(nextTrack, idx, reqId);
          }
        }, 4500);
      }

      const n = list.length;
      if (n > 1) {
        const neighbors = [
          list[(idx + 1) % n],
          list[(idx - 1 + n) % n],
          n > 2 ? list[(idx + 2) % n] : null,
          n > 3 ? list[(idx + 3) % n] : null,
        ].filter(Boolean) as Song[];
        if (neighbors.length > 0) {
          prewarmTracks(neighbors);
        }
      }
    });
    return () => {
      try {
        sub.remove();
      } catch {}
    };
  }, [playlist, recordPlay, syncLockScreen]);

  // Fetch real synced lyrics with memory cache + full metadata (matching desktop Lyrics.tsx)
  useEffect(() => {
    if (!currentSong) {
      setLyrics([]);
      setPlainLyrics("");
      setLrcDuration(0);
      lastFetchedDurRef.current = 0;
      return;
    }

    const cacheKey = `${currentSong.id}::${currentSong.title}::${currentSong.artist}`;
    const cached = lyricsCacheRef.current.get(cacheKey);
    if (cached) {
      setLyrics(cached.synced || []);
      setPlainLyrics(cached.plain || "");
      setLrcDuration(Number((cached as any).lrcDuration || 0));
      setLyricsLoading(false);
      return;
    }

    let cancelled = false;
    setLyricsLoading(true);
    setLyrics([]);
    setPlainLyrics("");
    setLrcDuration(0);
    const initDur = Math.round(currentSong.duration || 0);
    lastFetchedDurRef.current = initDur;

    api
      .get<LyricsResponse>("/lyrics", {
        params: {
          title: currentSong.title,
          artist: currentSong.artist,
          album: currentSong.album || "",
          duration: initDur,
          source: currentSong.source || "",
          source_id: currentSong.providerId || currentSong.id || "",
        },
      })
      .then((res) => {
        if (cancelled) return;
        const data = res.data;
        if (data?.found && ((data.synced && data.synced.length > 0) || data.plain)) {
          lyricsCacheRef.current.set(cacheKey, data);
        }
        if (data?.synced && data.synced.length > 0) {
          setLyrics(data.synced);
        }
        setPlainLyrics(data?.plain || "");
        setLrcDuration(Number((data as any)?.lrcDuration || 0));
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLyricsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [currentSong?.id]);

  // Re-fetch exact duration-matched synced LRC if actual loaded audio duration differs by >= 6s
  useEffect(() => {
    if (!currentSong || !status?.duration || status.duration <= 10) return;
    const actualDur = Math.round(status.duration);
    if (lrcDuration > 0 && Math.abs(actualDur - lrcDuration) < 6) return;
    if (lastFetchedDurRef.current > 0 && Math.abs(actualDur - lastFetchedDurRef.current) < 6) return;

    lastFetchedDurRef.current = actualDur;
    let cancelled = false;
    const cacheKey = `${currentSong.id}::${currentSong.title}::${currentSong.artist}`;

    api
      .get<LyricsResponse>("/lyrics", {
        params: {
          title: currentSong.title,
          artist: currentSong.artist,
          album: currentSong.album || "",
          duration: actualDur,
          source: currentSong.source || "",
          source_id: currentSong.providerId || currentSong.id || "",
        },
      })
      .then((res) => {
        if (cancelled) return;
        if (res.data?.found && res.data.synced && res.data.synced.length > 0) {
          lyricsCacheRef.current.set(cacheKey, res.data);
          setLyrics(res.data.synced);
          setPlainLyrics(res.data.plain || "");
          setLrcDuration(Number((res.data as any)?.lrcDuration || actualDur));
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [currentSong, status?.duration, lrcDuration]);

  // Automatic fallback if primary stream doesn't start playing within 4.5s
  const tryFallbackStream = useCallback(
    async (song: Song, idx: number, reqId: number) => {
      if (fallbackAttemptedRef.current === String(song.id)) return;
      fallbackAttemptedRef.current = String(song.id);

      let fallbackUri = "";
      try {
        const res = await api.get("/music/youtube", {
          params: {
            title: song.title,
            artist: song.artist,
            album: song.album || "",
            duration: Math.round(song.duration || 0),
          },
        });
        if (reqId !== playReqRef.current) return;
        const ids: string[] = Array.isArray(res.data?.ids)
          ? res.data.ids
          : res.data?.videoId
            ? [res.data.videoId]
            : [];

        if (ids[0]) {
          resolvedIdCacheRef.current.set(String(song.id), ids[0]);
          fallbackUri = buildMasterStreamUrl(song, ids[0]);
        }
      } catch {}

      if (reqId !== playReqRef.current) return;
      if (!fallbackUri && song.audioUrl) {
        fallbackUri = resolveUrl(song.audioUrl);
      }

      if (fallbackUri) {
        try {
          suppressTrackChangeRef.current = true;
          playlist.insert({ uri: fallbackUri }, idx);
          playlist.remove(idx + 1);
          playlist.skipTo(idx);
          playlist.play();
        } catch {
        } finally {
          setTimeout(() => {
            suppressTrackChangeRef.current = false;
          }, 120);
        }
      }
    },
    [playlist]
  );

  tryFallbackStreamRef.current = tryFallbackStream;

  const loadAndPlayIndex = useCallback(
    async (list: Song[], idx: number) => {
      const target = list[idx];
      if (!target) return;

      const reqId = ++playReqRef.current;
      setOptimisticPlayState(true);
      fallbackAttemptedRef.current = null;
      pendingSeekRef.current = null;
      setOptimisticSeek(null);

      const queueSig = list.map((s) => String(s.id)).join("|");
      const sameQueueLoaded =
        loadedQueueSigRef.current === queueSig && playlist.trackCount === list.length;

      try {
        suppressTrackChangeRef.current = true;
        if (!sameQueueLoaded) {
          playlist.clear();
          for (const item of list) {
            const uri = resolveTrackUri(item);
            if (uri) {
              playlist.add({ uri });
            }
          }
          loadedQueueSigRef.current = queueSig;
        }
        playlist.skipTo(idx);
        playlist.play();
        // Activate Lock Screen & Control Center MediaSession with Previous/Next + Seek Bar enabled
        syncLockScreen(target, !lockScreenActiveRef.current);

        // Defer play-history write slightly so frame 0 goes 100% to instant audio start
        setTimeout(() => {
          if (reqId === playReqRef.current) {
            recordPlay(target);
          }
        }, 350);
      } catch {
      } finally {
        setTimeout(() => {
          suppressTrackChangeRef.current = false;
        }, 120);
      }

      // Pre-warm the next 3 tracks in Railway RAM so Next/Skip is instant!
      const n = list.length;
      if (n > 1) {
        const neighbors = [
          list[(idx + 1) % n],
          list[(idx - 1 + n) % n],
          n > 2 ? list[(idx + 2) % n] : null,
          n > 3 ? list[(idx + 3) % n] : null,
        ].filter(Boolean) as Song[];
        if (neighbors.length > 0) {
          prewarmTracks(neighbors);
        }
      }

      // Fast fallback watchdog (4.5s) if stream hasn't started playing
      if (!isDirectTrack(target)) {
        setTimeout(() => {
          if (reqId !== playReqRef.current) return;
          if (!playlist.playing && Number(playlist.currentTime || 0) < 0.2) {
            tryFallbackStream(target, idx, reqId);
          }
        }, 4500);
      }
    },
    [playlist, resolveTrackUri, syncLockScreen, recordPlay, tryFallbackStream, setOptimisticPlayState]
  );

  const playSong = useCallback(
    async (song: Song, newQueue?: Song[]) => {
      const rawList =
        newQueue && newQueue.length > 0 ? newQueue : queueRef.current.length > 0 ? queueRef.current : [song];
      const nextList = rawList.filter((item) => Boolean(resolveTrackUri(item)));
      let idx = nextList.findIndex((s) => String(s.id) === String(song.id));
      let finalList = nextList;
      if (idx === -1 && resolveTrackUri(song)) {
        finalList = [song, ...nextList];
        idx = 0;
      }
      if (finalList.length === 0 || idx < 0) return;
      setQueue(finalList);
      setCurrentIndex(idx);
      await loadAndPlayIndex(finalList, idx);
    },
    [resolveTrackUri, loadAndPlayIndex]
  );

  const togglePlayPause = useCallback(async () => {
    if (!currentSong) return;
    if (isPlaying) {
      setOptimisticPlayState(false);
      playlist.pause();
    } else {
      setOptimisticPlayState(true);
      playlist.play();
    }
  }, [currentSong, isPlaying, playlist, setOptimisticPlayState]);

  const nextSong = useCallback(async () => {
    const list = queueRef.current;
    if (list.length === 0) return;
    const nextIdx = shuffleRef.current
      ? Math.floor(Math.random() * list.length)
      : (currentIndexRef.current + 1) % list.length;
    setCurrentIndex(nextIdx);
    await loadAndPlayIndex(list, nextIdx);
  }, [loadAndPlayIndex]);

  const prevSong = useCallback(async () => {
    const list = queueRef.current;
    if (list.length === 0) return;
    if (positionRef.current > 3) {
      const now = Date.now();
      const target = { sec: 0, at: now, until: now + 2200 };
      pendingSeekRef.current = target;
      setOptimisticSeek(target);
      await playlist.seekTo(0).catch(() => {});
      return;
    }
    const prevIdx = (currentIndexRef.current - 1 + list.length) % list.length;
    setCurrentIndex(prevIdx);
    await loadAndPlayIndex(list, prevIdx);
  }, [playlist, loadAndPlayIndex]);

  const seekTo = useCallback(
    async (sec: number) => {
      const clamped = Math.max(0, Math.min(sec, Math.max(0, durationSec - 0.5)));
      const now = Date.now();
      const target = { sec: clamped, at: now, until: now + 2500 };
      pendingSeekRef.current = target;
      setOptimisticSeek(target);
      try {
        await playlist.seekTo(clamped);
        if (!playlist.playing) {
          playlist.play();
        }
      } catch {}
    },
    [playlist, durationSec]
  );

  const toggleShuffle = useCallback(() => setShuffle((s) => !s), []);
  const cycleRepeat = useCallback(
    () => setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off")),
    []
  );

  const addToQueue = useCallback(
    (song: Song, playNext = false) => {
      const uri = resolveTrackUri(song);
      if (!uri) return;
      prewarmTracks([song], 1);

      const prev = queueRef.current;
      const curIdx = currentIndexRef.current;
      const existingIdx = prev.findIndex((x) => String(x.id) === String(song.id));
      if (existingIdx !== -1 && existingIdx === curIdx) {
        return;
      }

      const copy = [...prev];
      let adjustedCurIdx = curIdx;
      if (existingIdx !== -1) {
        copy.splice(existingIdx, 1);
        if (existingIdx < adjustedCurIdx) {
          adjustedCurIdx -= 1;
        }
        try {
          if (loadedQueueSigRef.current && existingIdx < playlist.trackCount) {
            playlist.remove(existingIdx);
          }
        } catch {}
      }

      if (playNext && adjustedCurIdx >= 0) {
        const insertIdx = Math.min(adjustedCurIdx + 1, copy.length);
        copy.splice(insertIdx, 0, song);
        try {
          if (loadedQueueSigRef.current) {
            playlist.insert({ uri }, insertIdx);
            loadedQueueSigRef.current = copy.map((s) => String(s.id)).join("|");
          }
        } catch {}
      } else {
        copy.push(song);
        try {
          if (loadedQueueSigRef.current) {
            playlist.add({ uri });
            loadedQueueSigRef.current = copy.map((s) => String(s.id)).join("|");
          }
        } catch {}
      }

      queueRef.current = copy;
      setQueue(copy);
      if (adjustedCurIdx !== curIdx) {
        currentIndexRef.current = adjustedCurIdx;
        setCurrentIndex(adjustedCurIdx);
      }
    },
    [playlist, resolveTrackUri]
  );

  const openActionSheet = useCallback(
    (song: Song, options?: SongSheetOptions) => emitOpenSongSheet(song, options),
    []
  );
  const closeActionSheet = useCallback(() => emitCloseSongSheet(), []);

  // Synchronous JSI read of exact ExoPlayer playback clock (eliminates 500ms-1000ms status event lag!)
  const getPreciseTime = useCallback(() => {
    if (pendingSeekRef.current && Date.now() < pendingSeekRef.current.until) {
      return pendingSeekRef.current.sec;
    }
    try {
      const live = Number(playlist.currentTime);
      if (Number.isFinite(live) && live >= 0) return live;
    } catch {}
    return positionRef.current;
  }, [playlist]);

  const playerValue = useMemo<PlayerContextValue>(
    () => ({
      queue,
      currentIndex,
      currentSong,
      isPlaying,
      isBuffering,
      durationSec,
      shuffle,
      repeat,
      nowPlayingOpen,
      actionSong: null,
      lyrics,
      plainLyrics,
      lrcDuration,
      lyricsLoading,
      getPreciseTime,
      setNowPlayingOpen,
      openActionSheet,
      closeActionSheet,
      playSong,
      togglePlayPause,
      nextSong,
      prevSong,
      seekTo,
      toggleShuffle,
      cycleRepeat,
      addToQueue,
    }),
    [
      queue,
      currentIndex,
      currentSong,
      isPlaying,
      isBuffering,
      durationSec,
      shuffle,
      repeat,
      nowPlayingOpen,
      lyrics,
      plainLyrics,
      lrcDuration,
      lyricsLoading,
      getPreciseTime,
      openActionSheet,
      closeActionSheet,
      playSong,
      togglePlayPause,
      nextSong,
      prevSong,
      seekTo,
      toggleShuffle,
      cycleRepeat,
      addToQueue,
    ]
  );

  const progressValue = useMemo<PlayerProgressValue>(
    () => ({ positionSec, durationSec }),
    [positionSec, durationSec]
  );

  return (
    <PlayerContext.Provider value={playerValue}>
      <PlayerProgressContext.Provider value={progressValue}>
        {children}
      </PlayerProgressContext.Provider>
    </PlayerContext.Provider>
  );
}

export function usePlayer() {
  return useContext(PlayerContext);
}

export function usePlayerProgress() {
  return useContext(PlayerProgressContext);
}
