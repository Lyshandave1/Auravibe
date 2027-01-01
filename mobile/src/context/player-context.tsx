import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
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
    if (!s?.title || !s?.artist) continue;
    if (isDirectTrack(s)) continue;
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

  if (prewarmedMap.size > 200) {
    const oldest = prewarmedMap.keys().next().value;
    if (oldest) prewarmedMap.delete(oldest);
  }
  if (fresh.length === 0) return;
  api.post("/music/prewarm", { tracks: fresh }).catch(() => {});
}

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
  const player = useAudioPlayer(null, { updateInterval: 200 });
  const status = useAudioPlayerStatus(player);

  const playReqRef = useRef(0);
  const handledFinishRef = useRef(false);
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

  const [lyrics, setLyrics] = useState<SyncedLyricLine[]>([]);
  const [plainLyrics, setPlainLyrics] = useState("");
  const [lrcDuration, setLrcDuration] = useState(0);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const lastFetchedDurRef = useRef(0);
  const lyricsCacheRef = useRef<Map<string, LyricsResponse>>(new Map());

  const currentSong = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;
  const isPlaying = Boolean(status?.playing);
  const isBuffering = Boolean(status?.isBuffering) && !isPlaying;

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

  useEffect(() => {
    setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: "doNotMix",
    }).catch(() => {});
  }, []);

  // Keep Android Foreground MediaSessionService + Lock Screen + Control Center widget active
  // so music keeps playing seamlessly even when the phone is locked or screen is off!
  useEffect(() => {
    if (!currentSong) return;
    try {
      const metadata = {
        title: currentSong.title,
        artist: currentSong.artist,
        albumTitle: currentSong.album || "Auravibe",
        artworkUrl: resolveUrl(currentSong.coverUrl) || undefined,
      };
      player.setActiveForLockScreen(true, metadata, {
        showSeekForward: true,
        showSeekBackward: true,
      });
    } catch {}
  }, [player, currentSong?.id, currentSong?.title, currentSong?.artist, currentSong?.album, currentSong?.coverUrl]);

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
    async (song: Song, reqId: number) => {
      if (fallbackAttemptedRef.current === String(song.id)) return;
      fallbackAttemptedRef.current = String(song.id);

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
          const ytMasterUrl = buildMasterStreamUrl(song, ids[0]);
          player.replace({ uri: ytMasterUrl });
          player.play();
          return;
        }
      } catch {}

      if (reqId !== playReqRef.current) return;
      if (song.audioUrl) {
        const fallbackUrl = resolveUrl(song.audioUrl);
        if (fallbackUrl) {
          player.replace({ uri: fallbackUrl });
          player.play();
        }
      }
    },
    [player]
  );

  const loadAndPlayIndex = useCallback(
    async (list: Song[], idx: number) => {
      const target = list[idx];
      if (!target) return;

      const reqId = ++playReqRef.current;
      handledFinishRef.current = false;
      fallbackAttemptedRef.current = null;
      pendingSeekRef.current = null;

      // Instant 0ms playback start: use direct URL, cached videoId, or instant cloudmaster master stream!
      let immediateUrl = "";
      if (isDirectTrack(target)) {
        immediateUrl = resolveUrl(target.audioUrl);
      } else {
        const cachedVid = resolvedIdCacheRef.current.get(String(target.id)) || "cloudmaster";
        immediateUrl = buildMasterStreamUrl(target, cachedVid);
      }

      if (immediateUrl) {
        try {
          player.replace({ uri: immediateUrl });
          player.play();
          // Immediately sync Lock Screen & Control Center metadata (works even when screen is locked!)
          player.setActiveForLockScreen(
            true,
            {
              title: target.title,
              artist: target.artist,
              albumTitle: target.album || "Auravibe",
              artworkUrl: resolveUrl(target.coverUrl) || undefined,
            },
            {
              showSeekForward: true,
              showSeekBackward: true,
            }
          );
          // Defer play-history write slightly so frame 0 goes 100% to instant audio start
          setTimeout(() => {
            if (reqId === playReqRef.current) {
              recordPlay(target);
            }
          }, 350);
        } catch {}
      }

      // Pre-warm the next 3 tracks in Railway RAM so Next/Skip is instant!
      const upcoming = [list[idx + 1], list[idx + 2], list[idx + 3]].filter(Boolean) as Song[];
      if (upcoming.length > 0) {
        prewarmTracks(upcoming);
      }

      // Fast fallback watchdog (4.5s) if stream hasn't started playing
      if (!isDirectTrack(target)) {
        setTimeout(() => {
          if (reqId !== playReqRef.current) return;
          if (!player.playing && Number(player.currentTime || 0) < 0.2) {
            tryFallbackStream(target, reqId);
          }
        }, 4500);
      }
    },
    [player, recordPlay, tryFallbackStream]
  );

  // Auto-advance when a track finishes
  useEffect(() => {
    if (!status?.didJustFinish) {
      handledFinishRef.current = false;
      return;
    }
    if (handledFinishRef.current || queue.length === 0) return;
    handledFinishRef.current = true;

    if (repeat === "one") {
      player.seekTo(0).catch(() => {});
      player.play();
      return;
    }

    const nextIdx = shuffle ? Math.floor(Math.random() * queue.length) : currentIndex + 1;
    if (nextIdx < queue.length) {
      setCurrentIndex(nextIdx);
      loadAndPlayIndex(queue, nextIdx);
    } else if (repeat === "all") {
      setCurrentIndex(0);
      loadAndPlayIndex(queue, 0);
    }
  }, [status?.didJustFinish, repeat, shuffle, currentIndex, queue, player, loadAndPlayIndex]);

  const playSong = useCallback(
    async (song: Song, newQueue?: Song[]) => {
      const nextList =
        newQueue && newQueue.length > 0 ? newQueue : queue.length > 0 ? queue : [song];
      let idx = nextList.findIndex((s) => String(s.id) === String(song.id));
      let finalList = nextList;
      if (idx === -1) {
        finalList = [song, ...nextList];
        idx = 0;
      }
      setQueue(finalList);
      setCurrentIndex(idx);
      await loadAndPlayIndex(finalList, idx);
    },
    [queue, loadAndPlayIndex]
  );

  const togglePlayPause = useCallback(async () => {
    if (!currentSong) return;
    if (isPlaying) player.pause();
    else player.play();
  }, [currentSong, isPlaying, player]);

  const nextSong = useCallback(async () => {
    if (queue.length === 0) return;
    const nextIdx = shuffle
      ? Math.floor(Math.random() * queue.length)
      : (currentIndex + 1) % queue.length;
    setCurrentIndex(nextIdx);
    await loadAndPlayIndex(queue, nextIdx);
  }, [queue, currentIndex, shuffle, loadAndPlayIndex]);

  const prevSong = useCallback(async () => {
    if (queue.length === 0) return;
    if (positionRef.current > 3) {
      const now = Date.now();
      const target = { sec: 0, at: now, until: now + 2200 };
      pendingSeekRef.current = target;
      setOptimisticSeek(target);
      await player.seekTo(0).catch(() => {});
      return;
    }
    const prevIdx = (currentIndex - 1 + queue.length) % queue.length;
    setCurrentIndex(prevIdx);
    await loadAndPlayIndex(queue, prevIdx);
  }, [queue, currentIndex, player, loadAndPlayIndex]);

  const seekTo = useCallback(
    async (sec: number) => {
      const clamped = Math.max(0, Math.min(sec, Math.max(0, durationSec - 0.5)));
      const now = Date.now();
      const target = { sec: clamped, at: now, until: now + 2500 };
      pendingSeekRef.current = target;
      setOptimisticSeek(target);
      try {
        await player.seekTo(clamped);
        if (!player.playing) {
          player.play();
        }
      } catch {}
    },
    [player, durationSec]
  );

  const toggleShuffle = useCallback(() => setShuffle((s) => !s), []);
  const cycleRepeat = useCallback(
    () => setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off")),
    []
  );

  const addToQueue = useCallback(
    (song: Song, playNext = false) => {
      setQueue((prev) => {
        const filtered = prev.filter((x) => String(x.id) !== String(song.id));
        if (playNext && currentIndex >= 0) {
          const copy = [...filtered];
          copy.splice(currentIndex + 1, 0, song);
          return copy;
        }
        return [...filtered, song];
      });
    },
    [currentIndex]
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
      const live = Number(player.currentTime);
      if (Number.isFinite(live) && live >= 0) return live;
    } catch {}
    return positionRef.current;
  }, [player]);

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
