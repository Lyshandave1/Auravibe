import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Platform } from "react-native";
import {
  requestNotificationPermissionsAsync,
  setAudioModeAsync,
  useAudioPlaylist,
  useAudioPlaylistStatus,
} from "expo-audio";
import { api, API_URL, resolveUrl } from "@/lib/api";
import { readCache, writeCache } from "@/lib/cache";
import { LyricsResponse, Song, SyncedLyricLine } from "@/types/api";
import { emitCloseSongSheet, emitOpenSongSheet, SongSheetOptions } from "@/lib/song-sheet-bus";
import {
  getOfflineAudioUriSync,
  getOfflineCoverUriSync,
  getOfflineLyricsSync,
  updateOfflineTrackLyrics,
} from "@/lib/offline-db";
import { useData } from "./data-context";
import { useOffline } from "./offline-context";

const STREAM_ENGINE_VERSION = "4";
const DIRECT_TRACK_SOURCES = new Set(["upload", "audius", "jamendo", "navidrome"]);

function buildMasterStreamUrl(
  song: Song,
  videoId = "cloudmaster",
  karaoke = false,
  vocalLevel = 0
): string {
  const params = new URLSearchParams();
  params.set("v", STREAM_ENGINE_VERSION);
  if (song.title) params.set("title", song.title);
  if (song.artist) params.set("artist", song.artist);
  if (song.album) params.set("album", song.album);
  if (song.duration) params.set("duration", String(Math.round(song.duration)));
  if (karaoke && vocalLevel < 100) {
    params.set("karaoke", "1");
    params.set("vocals", String(Math.max(0, Math.min(80, Math.round(vocalLevel / 20) * 20))));
  }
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
  karaokeMode: boolean;
  vocalLevel: number;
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
  toggleKaraoke: () => void;
  setVocalLevel: (level: number) => void;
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
  karaokeMode: false,
  vocalLevel: 0,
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
  toggleKaraoke: () => {},
  setVocalLevel: () => {},
  addToQueue: () => {},
});

const PlayerProgressContext = createContext<PlayerProgressValue>({
  positionSec: 0,
  durationSec: 0,
});

export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const { recordPlay } = useData();
  const { downloadSong } = useOffline();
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
  const [karaokeMode, setKaraokeMode] = useState(false);
  const [vocalLevel, setVocalLevelState] = useState(0);
  const karaokeModeRef = useRef(false);
  const vocalLevelRef = useRef(0);
  const karaokeResumeRef = useRef<{
    sec: number;
    shouldPlay: boolean;
    at: number;
    sawUnload: boolean;
  } | null>(null);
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
  const lyricsInFlightRef = useRef<Map<string, Promise<LyricsResponse | null>>>(new Map());
  const lyricsRevalidatedRef = useRef<Set<string>>(new Set());
  const activeLyricsKeyRef = useRef<string>("");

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
    // 0ms Offline Local File playback (SQLite + FileSystem) — works even in Airplane Mode
    if (!karaokeModeRef.current) {
      const offlineUri = getOfflineAudioUriSync(song.id);
      if (offlineUri) return offlineUri;
    }
    if (isDirectTrack(song)) {
      return resolveUrl(song.audioUrl);
    }
    const cachedVid = resolvedIdCacheRef.current.get(String(song.id)) || "cloudmaster";
    return buildMasterStreamUrl(song, cachedVid, karaokeModeRef.current, vocalLevelRef.current);
  }, []);

  const syncLockScreen = useCallback(
    (song: Song, forceActivate = false) => {
      const metadata = {
        title: song.title,
        artist: song.artist,
        albumTitle: song.album || "Auravibe",
        artworkUrl: getOfflineCoverUriSync(song.id) || resolveUrl(song.coverUrl) || undefined,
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

  const getLyricsCacheKey = useCallback((song: Song) => {
    return `${song.id}::${song.title}::${song.artist}`;
  }, []);

  const setBoundedLyricsCache = useCallback((key: string, data: LyricsResponse) => {
    lyricsCacheRef.current.set(key, data);
    while (lyricsCacheRef.current.size > 150) {
      const oldest = lyricsCacheRef.current.keys().next().value;
      if (!oldest) break;
      lyricsCacheRef.current.delete(oldest);
    }
  }, []);

  const fetchLyricsCached = useCallback(
    async (song: Song): Promise<LyricsResponse | null> => {
      const cacheKey = getLyricsCacheKey(song);
      const mem = lyricsCacheRef.current.get(cacheKey);
      if (mem) return mem;

      const offlineLyr = getOfflineLyricsSync(song.id);
      if (offlineLyr) {
        setBoundedLyricsCache(cacheKey, offlineLyr);
        return offlineLyr;
      }

      const existing = lyricsInFlightRef.current.get(cacheKey);
      if (existing) return existing;

      const diskKey = `lyr_${String(song.id || `${song.title}_${song.artist}`)
        .replace(/[^a-zA-Z0-9_-]/g, "_")
        .slice(0, 64)}`;

      const fetchFromServer = async (): Promise<LyricsResponse | null> => {
        try {
          const res = await api.get<LyricsResponse>("/lyrics", {
            params: {
              title: song.title,
              artist: song.artist,
              album: song.album || "",
              duration: Math.round(song.duration || 0),
              source: song.source || "",
              source_id: song.providerId || song.id || "",
            },
          });
          const data = res.data;
          if (data?.found && ((data.synced && data.synced.length > 0) || data.plain)) {
            setBoundedLyricsCache(cacheKey, data);
            writeCache(diskKey, data);
            if (getOfflineAudioUriSync(song.id)) {
              void updateOfflineTrackLyrics(String(song.id), data);
            }
          }
          return data || null;
        } catch {
          return null;
        }
      };

      const promise = (async (): Promise<LyricsResponse | null> => {
        try {
          try {
            const disk = await readCache<LyricsResponse>(diskKey);
            if (disk?.found && ((disk.synced && disk.synced.length > 0) || disk.plain)) {
              setBoundedLyricsCache(cacheKey, disk);
              // Silent SWR background revalidation once per session so manual v9:override fixes
              // on the backend automatically replace stale AsyncStorage lyrics without adding latency
              if (!lyricsRevalidatedRef.current.has(cacheKey)) {
                lyricsRevalidatedRef.current.add(cacheKey);
                void fetchFromServer().then((fresh) => {
                  if (!fresh?.found) return;
                  const freshLines = fresh.synced || [];
                  const diskLines = disk.synced || [];
                  const freshFirst = freshLines[0]?.time ?? freshLines[0]?.t ?? -1;
                  const diskFirst = diskLines[0]?.time ?? diskLines[0]?.t ?? -1;
                  const changed =
                    fresh.source === "override" ||
                    freshLines.length !== diskLines.length ||
                    Math.abs(Number(freshFirst) - Number(diskFirst)) >= 0.5;
                  if (changed && activeLyricsKeyRef.current === cacheKey) {
                    if (freshLines.length > 0) setLyrics(freshLines);
                    setPlainLyrics(fresh.plain || "");
                    setLrcDuration(Number((fresh as any)?.lrcDuration || 0));
                  }
                });
              }
              return disk;
            }
          } catch {}

          lyricsRevalidatedRef.current.add(cacheKey);
          return await fetchFromServer();
        } finally {
          lyricsInFlightRef.current.delete(cacheKey);
        }
      })();

      lyricsInFlightRef.current.set(cacheKey, promise);
      return promise;
    },
    [getLyricsCacheKey, setBoundedLyricsCache]
  );

  // Fetch real synced lyrics with 2-tier RAM + AsyncStorage cache & deduplicated in-flight prefetch
  useEffect(() => {
    if (!currentSong) {
      activeLyricsKeyRef.current = "";
      setLyrics([]);
      setPlainLyrics("");
      setLrcDuration(0);
      lastFetchedDurRef.current = 0;
      return;
    }

    const cacheKey = getLyricsCacheKey(currentSong);
    activeLyricsKeyRef.current = cacheKey;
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
    lastFetchedDurRef.current = Math.round(currentSong.duration || 0);

    fetchLyricsCached(currentSong)
      .then((data) => {
        if (cancelled) return;
        if (data?.synced && data.synced.length > 0) {
          setLyrics(data.synced);
        }
        setPlainLyrics(data?.plain || "");
        setLrcDuration(Number((data as any)?.lrcDuration || 0));
      })
      .finally(() => {
        if (!cancelled) setLyricsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [currentSong?.id, fetchLyricsCached, getLyricsCacheKey]);

  // Smart Auto-Cache: silently save currently playing track to SQLite + local disk after 6s of playback
  // so recently played songs work automatically offline (LRU capped at 30 songs / 250 MB)
  useEffect(() => {
    if (!currentSong || !isPlaying || karaokeModeRef.current) return;
    if (getOfflineAudioUriSync(currentSong.id)) return;
    const target = currentSong;
    const timer = setTimeout(() => {
      if (!getOfflineAudioUriSync(target.id)) {
        void downloadSong(target, false);
      }
    }, 6000);
    return () => clearTimeout(timer);
  }, [currentSong?.id, isPlaying, downloadSong]);

  // Silently prefetch lyrics for Next (+1, +2) and Previous (-1) tracks in queue so track transitions have 0ms lyrics!
  useEffect(() => {
    if (!currentSong || queue.length <= 1 || currentIndex < 0) return;
    const next1 = queue[(currentIndex + 1) % queue.length];
    const next2 = queue.length > 2 ? queue[(currentIndex + 2) % queue.length] : null;
    const prev1 = queue[(currentIndex - 1 + queue.length) % queue.length];

    // Prefetch next song lyrics right away after a tiny 350ms yield so current track starts first
    const t1 = setTimeout(() => {
      if (next1 && String(next1.id) !== String(currentSong.id)) {
        fetchLyricsCached(next1).catch(() => {});
      }
    }, 350);

    // Prefetch +2 and -1 slightly later
    const t2 = setTimeout(() => {
      if (next2 && String(next2.id) !== String(currentSong.id)) {
        fetchLyricsCached(next2).catch(() => {});
      }
      if (prev1 && String(prev1.id) !== String(currentSong.id) && String(prev1.id) !== String(next1?.id)) {
        fetchLyricsCached(prev1).catch(() => {});
      }
    }, 1200);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [currentSong?.id, currentIndex, queue, fetchLyricsCached]);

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
          setBoundedLyricsCache(cacheKey, res.data);
          const diskKey = `lyr_${String(currentSong.id || `${currentSong.title}_${currentSong.artist}`)
            .replace(/[^a-zA-Z0-9_-]/g, "_")
            .slice(0, 64)}`;
          writeCache(diskKey, res.data);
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
      if (getOfflineAudioUriSync(song.id)) return;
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

      const queueSig = list
        .map((s) => `${String(s.id)}:${getOfflineAudioUriSync(s.id) ? 1 : 0}`)
        .join("|");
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

  const karaokePrewarmedRef = useRef<Set<string>>(new Set());
  const karaokeStepsPrewarmedRef = useRef<Set<string>>(new Set());

  // Silently pre-warm the pure instrumental stream in background when a song is active
  // so tapping the 🎤 Sing button switches instantaneously with zero loading delay!
  useEffect(() => {
    if (!currentSong || isDirectTrack(currentSong)) return;
    const sid = String(currentSong.id);
    if (karaokePrewarmedRef.current.has(sid)) return;
    karaokePrewarmedRef.current.add(sid);
    if (karaokePrewarmedRef.current.size > 40) {
      const first = karaokePrewarmedRef.current.values().next().value;
      if (first) karaokePrewarmedRef.current.delete(first);
    }
    const instUrl = `${buildMasterStreamUrl(currentSong, "cloudmaster", true, 0)}&prewarm=1`;
    const t = setTimeout(() => {
      fetch(instUrl).catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [currentSong?.id]);

  // Once Karaoke Sing Mode is ON, pre-warm vocal slider steps (20/40/60/80%) sequentially in background
  // so sliding the vocal bar switches instantaneously (~15ms from backend RAM) with zero loading!
  useEffect(() => {
    if (!karaokeMode || !currentSong || isDirectTrack(currentSong)) return;
    const sid = String(currentSong.id);
    if (karaokeStepsPrewarmedRef.current.has(sid)) return;
    karaokeStepsPrewarmedRef.current.add(sid);
    if (karaokeStepsPrewarmedRef.current.size > 20) {
      const first = karaokeStepsPrewarmedRef.current.values().next().value;
      if (first) karaokeStepsPrewarmedRef.current.delete(first);
    }
    let cancelled = false;
    (async () => {
      for (const step of [40, 60, 20, 80]) {
        if (cancelled) return;
        const stepUrl = buildMasterStreamUrl(currentSong, "cloudmaster", true, step);
        try {
          await fetch(stepUrl, { headers: { Range: "bytes=0-1023" } });
        } catch {}
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [karaokeMode, currentSong?.id]);

  const karaokeSwapTokenRef = useRef(0);

  // Resume exact timestamp ONLY after ExoPlayer actually finishes loading the NEW swapped stream
  // (guards against the stale status.isLoaded === true frame from the previous track!)
  useEffect(() => {
    const pending = karaokeResumeRef.current;
    if (!pending) return;
    if (!status.isLoaded || status.isBuffering) {
      pending.sawUnload = true;
      return;
    }
    // Wait until ExoPlayer has transitioned through unload/buffer OR 300ms has elapsed
    if (!pending.sawUnload && Date.now() - pending.at < 300) return;

    karaokeResumeRef.current = null;
    try {
      const targetSec =
        status.duration > 2 ? Math.min(pending.sec, status.duration - 0.5) : pending.sec;
      if (targetSec > 0.5 && Math.abs((status.currentTime || 0) - targetSec) > 1.0) {
        playlist.seekTo(targetSec).catch(() => {});
      }
      if (pending.shouldPlay) {
        playlist.play();
      }
    } catch {}
  }, [status.isLoaded, status.isBuffering, status.duration, status.currentTime, playlist]);

  const reloadCurrentStreamAtPosition = useCallback(() => {
    const list = queueRef.current;
    const idx = currentIndexRef.current;
    const active = idx >= 0 ? list[idx] : null;
    if (!active || isDirectTrack(active)) return;

    const swapToken = ++karaokeSwapTokenRef.current;
    const resumeSec = Math.max(0, positionRef.current);
    const shouldPlay = Boolean(status.playing || optimisticPlaying);
    const newUri = resolveTrackUri(active);
    if (!newUri) return;

    const now = Date.now();
    const pendingSeek = { sec: resumeSec, at: now, until: now + 3500 };
    pendingSeekRef.current = pendingSeek;
    setOptimisticSeek(pendingSeek);
    karaokeResumeRef.current = { sec: resumeSec, shouldPlay, at: now, sawUnload: false };

    try {
      suppressTrackChangeRef.current = true;
      if (loadedQueueSigRef.current && idx >= 0 && idx < playlist.trackCount) {
        playlist.insert({ uri: newUri }, idx + 1);
        playlist.skipTo(idx + 1);
        playlist.remove(idx);
      } else {
        playlist.clear();
        for (const item of list) {
          const uri = resolveTrackUri(item);
          if (uri) {
            playlist.add({ uri });
          }
        }
        loadedQueueSigRef.current = list.map((s) => String(s.id)).join("|");
        playlist.skipTo(idx);
      }
      if (shouldPlay) {
        setOptimisticPlayState(true);
        playlist.play();
      }
      // Safety check if cached stream loaded without toggling status.isLoaded
      setTimeout(() => {
        if (swapToken !== karaokeSwapTokenRef.current) return;
        const p = karaokeResumeRef.current;
        if (p && status.isLoaded && !status.isBuffering) {
          karaokeResumeRef.current = null;
          try {
            if (p.sec > 0.5) playlist.seekTo(p.sec).catch(() => {});
            if (p.shouldPlay) playlist.play();
          } catch {}
        }
      }, 450);
    } catch {
      karaokeResumeRef.current = null;
    } finally {
      setTimeout(() => {
        suppressTrackChangeRef.current = false;
      }, 160);
    }
  }, [playlist, resolveTrackUri, status.playing, status.isLoaded, status.isBuffering, optimisticPlaying, setOptimisticPlayState]);

  const toggleKaraoke = useCallback(() => {
    const next = !karaokeModeRef.current;
    const wasModified = karaokeModeRef.current && vocalLevelRef.current < 100;
    karaokeModeRef.current = next;
    setKaraokeMode(next);
    if (next) {
      vocalLevelRef.current = 0;
      setVocalLevelState(0);
      reloadCurrentStreamAtPosition();
    } else if (wasModified) {
      reloadCurrentStreamAtPosition();
    }
  }, [reloadCurrentStreamAtPosition]);

  const setVocalLevel = useCallback(
    (level: number) => {
      const clamped = Math.max(0, Math.min(100, Math.round(level / 20) * 20));
      const changed = !karaokeModeRef.current || vocalLevelRef.current !== clamped;
      vocalLevelRef.current = clamped;
      setVocalLevelState(clamped);
      if (!karaokeModeRef.current) {
        karaokeModeRef.current = true;
        setKaraokeMode(true);
      }
      if (changed) {
        reloadCurrentStreamAtPosition();
      }
    },
    [reloadCurrentStreamAtPosition]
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
      karaokeMode,
      vocalLevel,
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
      toggleKaraoke,
      setVocalLevel,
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
      karaokeMode,
      vocalLevel,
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
      toggleKaraoke,
      setVocalLevel,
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
