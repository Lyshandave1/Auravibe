import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BackHandler,
  FlatList,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { api, formatDuration, resolveUrl } from "@/lib/api";
import { getMemCache, readCache, writeCache } from "@/lib/cache";
import { prefetchImages } from "@/lib/image-prefetch";
import { useAppTheme } from "@/context/theme-context";
import { useData } from "@/context/data-context";
import { useOffline } from "@/context/offline-context";
import { prewarmTracks, usePlayer } from "@/context/player-context";
import { PlayingBars } from "@/components/playing-bars";
import { Tap as Pressable } from "@/components/tap";
import { Artist, CategoryItem, FeedData, Song } from "@/types/api";

const RECENT_KEY = "av_mobile_recent_searches_v2";
const LEGACY_RECENT_KEY = "av_mobile_recent_searches";
const ROW_HEIGHT = 62;

interface CachedSearch {
  songs: Song[];
  artists: Artist[];
}

type RecentEntry =
  | { type: "query"; key: string; term: string }
  | { type: "artist"; key: string; name: string; image?: string }
  | { type: "song"; key: string; song: Song };

function normKey(s?: string): string {
  return (s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

interface SearchSongRowProps {
  song: Song;
  isCurrent: boolean;
  isPlaying: boolean;
  isOfflineSaved: boolean;
  fgColor: string;
  mutedColor: string;
  accentColor: string;
  surfaceAltColor: string;
  borderColor: string;
  onPress: (song: Song, isCurrent: boolean) => void;
  onMore: (song: Song) => void;
}

const SearchSongRow = React.memo(function SearchSongRow({
  song,
  isCurrent,
  isPlaying,
  isOfflineSaved,
  fgColor,
  mutedColor,
  accentColor,
  surfaceAltColor,
  borderColor,
  onPress,
  onMore,
}: SearchSongRowProps) {
  const cover = resolveUrl(song.coverUrl);
  return (
    <View>
      <Pressable onPress={() => onPress(song, isCurrent)} style={styles.songRow}>
        <View style={styles.songArtWrap}>
          {cover ? (
            <Image
              source={{ uri: cover }}
              style={[styles.songArt, { backgroundColor: surfaceAltColor }]}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={0}
            />
          ) : (
            <View style={[styles.songArt, { backgroundColor: surfaceAltColor }]} />
          )}
          {isCurrent && (
            <View style={styles.artPlayingOverlay}>
              <PlayingBars playing={isPlaying} color="#ffffff" />
            </View>
          )}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            numberOfLines={1}
            style={[styles.songTitle, { color: isCurrent ? accentColor : fgColor }]}
          >
            {song.title}
          </Text>
          <View style={styles.songSubRow}>
            {isOfflineSaved && (
              <Ionicons
                name="cloud-done"
                size={13}
                color={accentColor}
                style={{ marginRight: 4 }}
              />
            )}
            <Text numberOfLines={1} style={[styles.songSub, { color: mutedColor }]}>
              {song.artist}
            </Text>
          </View>
        </View>
        <Text style={[styles.durText, { color: mutedColor }]}>
          {formatDuration(song.duration)}
        </Text>
        <Pressable
          onPress={(e) => {
            e.stopPropagation();
            onMore(song);
          }}
          hitSlop={10}
          style={styles.moreBtn}
        >
          <Ionicons name="ellipsis-horizontal" size={18} color={mutedColor} />
        </Pressable>
      </Pressable>
      <View style={[styles.rowDivider, { backgroundColor: borderColor }]} />
    </View>
  );
});

export default function SearchScreen() {
  const { colors, mode } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const router = useRouter();
  const { q: initialQ } = useLocalSearchParams<{ q?: string }>();
  const { currentSong, isPlaying, playSong, togglePlayPause, openActionSheet } = usePlayer();
  const { favorites, history } = useData();
  const { downloadedSongs, downloadedIds } = useOffline();

  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [query, setQuery] = useState(initialQ || "");
  const [searchFocused, setSearchFocused] = useState(Boolean(initialQ));
  const [filter, setFilter] = useState<"All" | "Songs" | "Artists">("All");
  const [songs, setSongs] = useState<Song[]>([]);
  const [artists, setArtists] = useState<Artist[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>(
    () => getMemCache<CategoryItem[]>("categories") || []
  );
  const [recentEntries, setRecentEntries] = useState<RecentEntry[]>([]);
  const [searching, setSearching] = useState(false);
  const [settledQuery, setSettledQuery] = useState("");
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    const showSub = Keyboard.addListener("keyboardDidShow", (e) => {
      setKeyboardHeight(e.endCoordinates?.height || 0);
    });
    const hideSub = Keyboard.addListener("keyboardDidHide", () => {
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const searchSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const lastImmediateQueryRef = useRef("");
  const latestQueryRef = useRef("");
  latestQueryRef.current = query.trim();
  const settledQueryRef = useRef("");
  settledQueryRef.current = settledQuery;
  const lastLiveFireTsRef = useRef(0);
  const tappedItemForQueryRef = useRef("");
  const songsRef = useRef<Song[]>(songs);
  songsRef.current = songs;
  const sessionSongsPoolRef = useRef<Song[]>([]);
  const sessionArtistsPoolRef = useRef<Artist[]>([]);
  const localIndexRef = useRef({ downloadedSongs, favorites, history });
  localIndexRef.current = { downloadedSongs, favorites, history };

  const catCardWidth = useMemo(() => Math.floor((screenWidth - 32 - 10) / 2), [screenWidth]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (typeof initialQ === "string" && initialQ.trim()) {
      setQuery(initialQ);
      setSearchFocused(true);
    }
  }, [initialQ]);

  const persistRecent = useCallback((next: RecentEntry[]) => {
    AsyncStorage.setItem(RECENT_KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  const pushRecentEntry = useCallback(
    (entry: RecentEntry) => {
      setRecentEntries((prev) => {
        const next = [entry, ...prev.filter((x) => x.key !== entry.key)].slice(0, 10);
        persistRecent(next);
        return next;
      });
    },
    [persistRecent]
  );

  const saveRecentQuery = useCallback(
    (term: string) => {
      const clean = term.trim();
      if (clean.length < 2) return;
      pushRecentEntry({ type: "query", key: `q:${clean.toLowerCase()}`, term: clean });
    },
    [pushRecentEntry]
  );

  const saveRecentArtist = useCallback(
    (name: string, image?: string) => {
      const clean = name.trim();
      if (!clean) return;
      pushRecentEntry({
        type: "artist",
        key: `a:${clean.toLowerCase()}`,
        name: clean,
        image,
      });
    },
    [pushRecentEntry]
  );

  const saveRecentSong = useCallback(
    (song: Song) => {
      if (!song?.id) return;
      pushRecentEntry({ type: "song", key: `s:${String(song.id)}`, song });
    },
    [pushRecentEntry]
  );

  const removeRecentEntry = useCallback(
    (key: string) => {
      setRecentEntries((prev) => {
        const next = prev.filter((x) => x.key !== key);
        persistRecent(next);
        return next;
      });
    },
    [persistRecent]
  );

  const clearAllRecent = useCallback(() => {
    setRecentEntries([]);
    AsyncStorage.removeItem(RECENT_KEY).catch(() => {});
    AsyncStorage.removeItem(LEGACY_RECENT_KEY).catch(() => {});
  }, []);

  // Load recent searches (with seamless migration from legacy string[] format) & categories
  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(RECENT_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            setRecentEntries(parsed);
            return;
          }
        }
        const legacy = await AsyncStorage.getItem(LEGACY_RECENT_KEY);
        if (legacy) {
          const parsed = JSON.parse(legacy);
          if (Array.isArray(parsed)) {
            const migrated: RecentEntry[] = parsed
              .filter((x): x is string => typeof x === "string" && x.trim().length >= 2)
              .slice(0, 10)
              .map((term) => ({ type: "query", key: `q:${term.toLowerCase()}`, term }));
            setRecentEntries(migrated);
            persistRecent(migrated);
          }
        }
      } catch {}
    })();

    readCache<CategoryItem[]>("categories").then((cached) => {
      if (cached?.length) setCategories(cached);
    });

    api
      .get<CategoryItem[]>("/content/categories")
      .then((res) => {
        if (Array.isArray(res.data)) {
          setCategories(res.data);
          writeCache("categories", res.data);
        }
      })
      .catch(() => {});
  }, [persistRecent]);

  // Prefetch category cover images + silently warm top 6 Browse Categories for 0ms tap
  useEffect(() => {
    if (!categories.length) return;
    prefetchImages(
      categories.slice(0, 16).map((c) => c.image || c.imageUrl || c.coverUrl),
      16
    );
    const t = setTimeout(() => {
      categories.slice(0, 6).forEach((cat) => {
        const name = (cat?.name || "").trim();
        if (!name) return;
        const key = `search_v6_${name.toLowerCase()}`;
        if (getMemCache(key)) return;
        api
          .get<{ songs?: Song[]; artists?: Artist[] }>("/music/search", {
            params: { q: name, limit: 35 },
            timeout: 8000,
          })
          .then((res) => {
            const foundSongs = Array.isArray(res.data?.songs) ? res.data.songs : [];
            const foundArtists = Array.isArray(res.data?.artists) ? res.data.artists : [];
            if (foundSongs.length > 0 || foundArtists.length > 0) {
              writeCache(key, { songs: foundSongs, artists: foundArtists });
            }
          })
          .catch(() => {});
      });
    }, 600);
    return () => clearTimeout(t);
  }, [categories]);

  // Instant 0ms local matches across Session Pool + Offline Downloads + Favorites + History + Home Feed + Top Artists
  // Uses localIndexRef so playing/favoriting/downloading a track NEVER retriggers the search effect!
  const getInstantLocalMatches = useCallback((clean: string): CachedSearch => {
    const q = normKey(clean);
    if (!q) return { songs: [], artists: [] };

    const { downloadedSongs: dl, favorites: favs, history: hist } = localIndexRef.current;
    const feed = getMemCache<FeedData>("home_feed");
    const cachedArtists = getMemCache<Artist[]>("top_artists") || [];
    const historySongs: Song[] = hist.map((h) => h.song).filter(Boolean);

    const pool: Song[] = [
      ...sessionSongsPoolRef.current,
      ...dl,
      ...favs,
      ...historySongs,
      ...(feed?.popular || []),
      ...(feed?.recommended || []),
      ...(feed?.new_releases || []),
    ];

      const seen = new Set<string>();
      const scoredSongs: Array<{ song: Song; score: number }> = [];

      for (const s of pool) {
        if (!s?.id || !s.title) continue;
        const dedupeKey = `${normKey(s.title)}::${normKey(s.artist)}`;
        if (seen.has(dedupeKey)) continue;
        const t = normKey(s.title);
        const a = normKey(s.artist);
        const al = normKey(s.album);
        const full = `${t} ${a}`;
        let score = 0;
        if (t === q) score = 100;
        else if (t.startsWith(q)) score = 80;
        else if (a === q) score = 75;
        else if (a.startsWith(q)) score = 60;
        else if (t.includes(q)) score = 45;
        else if (a.includes(q)) score = 35;
        else if (full.includes(q)) score = 30;
        else if (al.includes(q)) score = 20;
        if (score > 0) {
          seen.add(dedupeKey);
          scoredSongs.push({ song: s, score });
        }
      }

      scoredSongs.sort((x, y) => y.score - x.score);
      const localSongs = scoredSongs.slice(0, 20).map((x) => x.song);

      const artistPool = [...sessionArtistsPoolRef.current, ...cachedArtists];
      const seenArt = new Set<string>();
      const localArtists = artistPool
        .filter((a) => {
          const k = normKey(a.name);
          if (!k || seenArt.has(k) || !k.includes(q)) return false;
          seenArt.add(k);
          return true;
        })
        .sort((x, y) => {
          const xn = normKey(x.name);
          const yn = normKey(y.name);
          const xs = xn === q ? 3 : xn.startsWith(q) ? 2 : 1;
          const ys = yn === q ? 3 : yn.startsWith(q) ? 2 : 1;
          return ys - xs;
        })
        .slice(0, 6);

    return { songs: localSongs, artists: localArtists };
  }, []);

  const mergeIntoSessionPool = useCallback((foundSongs: Song[], foundArtists: Artist[]) => {
    if (foundSongs.length > 0) {
      const seenS = new Set<string>();
      const mergedS: Song[] = [];
      for (const s of [...foundSongs, ...sessionSongsPoolRef.current]) {
        // Dedupe by normalized title::artist (not just trackId) so fresh official Studio Album releases
        // like "Mahika (Senaryo)" ALWAYS replace older single trackIds like "Mahika - Single"!
        const k = `${normKey(s.title)}::${normKey(s.artist)}`;
        if (!s.title || seenS.has(k)) continue;
        seenS.add(k);
        mergedS.push(s);
        if (mergedS.length >= 120) break;
      }
      sessionSongsPoolRef.current = mergedS;
    }
    if (foundArtists.length > 0) {
      const seenA = new Set<string>();
      const mergedA: Artist[] = [];
      for (const a of [...foundArtists, ...sessionArtistsPoolRef.current]) {
        const k = (a.name || "").toLowerCase().trim();
        if (!k || seenA.has(k)) continue;
        seenA.add(k);
        mergedA.push(a);
        if (mergedA.length >= 30) break;
      }
      sessionArtistsPoolRef.current = mergedA;
    }
  }, []);

  const executeSearch = useCallback(
    async (raw: string, shouldSaveRecent = false, fastMode = false) => {
      const clean = raw.trim();
      if (!clean) {
        abortRef.current?.abort();
        setSongs([]);
        setArtists([]);
        setSearching(false);
        setSettledQuery("");
        return;
      }

      const cacheKey = `search_v6_${clean.toLowerCase()}`;
      // In fast live-typing mode, do NOT abort in-flight prefix queries — let them finish and feed sessionSongsPoolRef!
      if (!fastMode) {
        abortRef.current?.abort();
      }
      const controller = new AbortController();
      if (!fastMode) {
        abortRef.current = controller;
      }
      const mySeq = ++searchSeqRef.current;

      const memHit = getMemCache<CachedSearch>(cacheKey);
      if (memHit) {
        setSongs(memHit.songs);
        setArtists(memHit.artists);
        setSearching(false);
        setSettledQuery(clean.toLowerCase());
        if (memHit.songs.length > 0) prewarmTracks(memHit.songs, 8);
        if (shouldSaveRecent && (memHit.songs.length > 0 || memHit.artists.length > 0)) {
          saveRecentQuery(clean);
        }
        return;
      }

      // Instant 0ms local matches (Session Pool + Downloads + Favorites + History + Home Feed + Top Artists)
      const local = getInstantLocalMatches(clean);
      if (local.songs.length > 0 || local.artists.length > 0) {
        setSongs(local.songs);
        setArtists(local.artists);
        if (local.songs.length > 0) prewarmTracks(local.songs, 6);
      }

      // Hydrate disk search cache (~5ms) while live network runs (never overwrite fresh network results)
      let networkFinished = false;
      readCache<CachedSearch>(cacheKey).then((diskHit) => {
        if (!networkFinished && diskHit && mySeq === searchSeqRef.current) {
          setSongs(diskHit.songs);
          setArtists(diskHit.artists);
          if (diskHit.songs.length > 0) prewarmTracks(diskHit.songs, 8);
        }
      });

      setSearching(true);
      try {
        const res = await api.get<{ songs?: Song[]; artists?: Artist[] }>("/music/search", {
          params: fastMode
            ? { q: clean, limit: 35, fast: 1 }
            : { q: clean, limit: 35 },
          signal: controller.signal,
        });
        networkFinished = true;
        const foundSongs = Array.isArray(res.data?.songs) ? res.data.songs : [];
        const foundArtists = Array.isArray(res.data?.artists) ? res.data.artists : [];

        // Always enrich session RAM pool & cache even if user already typed 1-2 more letters!
        mergeIntoSessionPool(foundSongs, foundArtists);
        writeCache(cacheKey, { songs: foundSongs, artists: foundArtists });

        if (mySeq !== searchSeqRef.current) {
          // User kept typing while this prefix query was in flight -> if the latest query hasn't settled yet,
          // immediately filter the freshly arrived songs against their latest text (never overwrite already-settled results!)
          const currentLatest = latestQueryRef.current;
          if (
            currentLatest &&
            settledQueryRef.current !== currentLatest.toLowerCase() &&
            currentLatest.toLowerCase().startsWith(clean.toLowerCase())
          ) {
            const refined = getInstantLocalMatches(currentLatest);
            if (refined.songs.length > 0 || refined.artists.length > 0) {
              setSongs(refined.songs);
              setArtists(refined.artists);
            }
          }
          return;
        }

        setSongs(foundSongs);
        setArtists(foundArtists);
        setSettledQuery(clean.toLowerCase());
        if (foundSongs.length > 0) prewarmTracks(foundSongs, 8);
        foundArtists.slice(0, 2).forEach((art) => {
          if (!art?.name) return;
          const aKey = `artist_${art.name.toLowerCase()}`;
          if (getMemCache(aKey)) return;
          api
            .get(`/music/artist/${encodeURIComponent(art.name)}`, { timeout: 8000 })
            .then((r) => {
              if (r.data) writeCache(aKey, r.data);
            })
            .catch(() => {});
        });
        if (shouldSaveRecent && (foundSongs.length > 0 || foundArtists.length > 0)) {
          saveRecentQuery(clean);
        }
      } catch {
        networkFinished = true;
        if (mySeq !== searchSeqRef.current || controller.signal.aborted) return;
        const fallback = getInstantLocalMatches(clean);
        setSongs(fallback.songs);
        setArtists(fallback.artists);
        setSettledQuery(clean.toLowerCase());
      } finally {
        if (mySeq === searchSeqRef.current) {
          setSearching(false);
        }
      }
    },
    [saveRecentQuery, getInstantLocalMatches, mergeIntoSessionPool]
  );

  const selectPresetQuery = useCallback(
    (term: string, shouldSave: boolean) => {
      const clean = term.trim();
      lastImmediateQueryRef.current = clean;
      setFilter("All");
      setSearchFocused(true);
      setQuery(clean);
      Keyboard.dismiss();
      executeSearch(clean, shouldSave);
    },
    [executeSearch]
  );

  const handleCancelSearch = useCallback(() => {
    const clean = latestQueryRef.current;
    if (
      clean.length >= 2 &&
      settledQueryRef.current === clean.toLowerCase() &&
      tappedItemForQueryRef.current !== clean.toLowerCase() &&
      (songsRef.current.length > 0 || artists.length > 0)
    ) {
      saveRecentQuery(clean);
    }
    abortRef.current?.abort();
    searchSeqRef.current += 1;
    lastImmediateQueryRef.current = "";
    tappedItemForQueryRef.current = "";
    setQuery("");
    setFilter("All");
    setSongs([]);
    setArtists([]);
    setSearching(false);
    setSettledQuery("");
    setSearchFocused(false);
    inputRef.current?.blur();
    Keyboard.dismiss();
  }, [artists.length, saveRecentQuery]);

  const handleClearInput = useCallback(() => {
    const clean = latestQueryRef.current;
    if (
      clean.length >= 2 &&
      settledQueryRef.current === clean.toLowerCase() &&
      tappedItemForQueryRef.current !== clean.toLowerCase() &&
      (songsRef.current.length > 0 || artists.length > 0)
    ) {
      saveRecentQuery(clean);
    }
    abortRef.current?.abort();
    searchSeqRef.current += 1;
    lastImmediateQueryRef.current = "";
    tappedItemForQueryRef.current = "";
    setQuery("");
    setFilter("All");
    setSongs([]);
    setArtists([]);
    setSearching(false);
    setSettledQuery("");
    inputRef.current?.focus();
  }, [artists.length, saveRecentQuery]);

  // Auto-save completed live-typed queries (e.g. "panaginip", "mahika") after 1.1s on settled results
  // so partial prefixes while typing are NEVER saved, while real finished searches always appear in Recent Searches!
  useEffect(() => {
    const clean = query.trim();
    if (
      clean.length < 2 ||
      searching ||
      settledQuery !== clean.toLowerCase() ||
      (songs.length === 0 && artists.length === 0)
    ) {
      return;
    }
    const t = setTimeout(() => {
      if (
        latestQueryRef.current.toLowerCase() === clean.toLowerCase() &&
        tappedItemForQueryRef.current !== clean.toLowerCase()
      ) {
        saveRecentQuery(clean);
      }
    }, 1100);
    return () => clearTimeout(t);
  }, [query, searching, settledQuery, songs.length, artists.length, saveRecentQuery]);

  useEffect(() => {
    const clean = query.trim();
    if (!clean) {
      lastImmediateQueryRef.current = "";
      lastLiveFireTsRef.current = 0;
      abortRef.current?.abort();
      searchSeqRef.current += 1;
      setSongs([]);
      setArtists([]);
      setSearching(false);
      setSettledQuery("");
      return;
    }

    if (lastImmediateQueryRef.current === clean) {
      lastImmediateQueryRef.current = "";
      return;
    }

    const memHit = getMemCache<CachedSearch>(`search_v6_${clean.toLowerCase()}`);
    if (memHit) {
      setSongs(memHit.songs);
      setArtists(memHit.artists);
      setSearching(false);
      setSettledQuery(clean.toLowerCase());
      if (memHit.songs.length > 0) prewarmTracks(memHit.songs, 8);
      return;
    }

    // 0ms instant local + session-pool match on every single keystroke
    const local = getInstantLocalMatches(clean);
    if (local.songs.length > 0 || local.artists.length > 0) {
      setSongs(local.songs);
      setArtists(local.artists);
    }

    // For 1-char queries, keep 0ms local matches only (avoid wasting network sockets on single-letter noise)
    if (clean.length < 2) {
      return;
    }

    // Leading + trailing fast-typing engine:
    // - Fires immediately (0ms wait) every 180ms WHILE typing fast so early prefixes populate results mid-word!
    // - Plus a crisp 50ms trailing fire the instant you stop typing so the exact final word is always caught!
    const now = Date.now();
    if (now - lastLiveFireTsRef.current >= 180) {
      lastLiveFireTsRef.current = now;
      executeSearch(clean, false, true);
      return;
    }

    const timer = setTimeout(() => {
      lastLiveFireTsRef.current = Date.now();
      executeSearch(clean, false, true);
    }, 50);

    return () => clearTimeout(timer);
  }, [query, executeSearch, getInstantLocalMatches]);

  const currentSongId = currentSong ? String(currentSong.id) : "";
  const hasQuery = query.trim().length > 0;
  const isActiveSearchMode = searchFocused || hasQuery;

  // Real live trending artists & songs (0ms from RAM cache), deduped against Recent Searches
  const trendingSuggestions = useMemo(() => {
    const feed = getMemCache<FeedData>("home_feed");
    const cachedArtists = getMemCache<Artist[]>("top_artists") || [];
    const topArt = cachedArtists
      .slice(0, 6)
      .filter(
        (art) =>
          !recentEntries.some(
            (r) => r.type === "artist" && r.name.toLowerCase() === art.name.toLowerCase()
          )
      )
      .slice(0, 4);
    const topSongs = (feed?.popular || [])
      .slice(0, 10)
      .filter(
        (song) =>
          !recentEntries.some(
            (r) => r.type === "song" && String(r.song.id) === String(song.id)
          )
      )
      .slice(0, 6);
    return { artists: topArt, songs: topSongs };
  }, [isActiveSearchMode, recentEntries]);

  // Pre-warm top 4 Trending Artists + 6 Trending Songs + top 4 Recent Queries into RAM so tapping any is 0ms instant
  useEffect(() => {
    if (!isActiveSearchMode) return;
    if (trendingSuggestions.songs.length > 0) {
      prewarmTracks(trendingSuggestions.songs, 6);
    }
    trendingSuggestions.artists.forEach((art) => {
      if (!art?.name) return;
      const aKey = `artist_${art.name.toLowerCase()}`;
      if (getMemCache(aKey)) return;
      api
        .get(`/music/artist/${encodeURIComponent(art.name)}`, { timeout: 8000 })
        .then((r) => {
          if (r.data) writeCache(aKey, r.data);
        })
        .catch(() => {});
    });
    recentEntries
      .filter((r): r is Extract<RecentEntry, { type: "query" }> => r.type === "query")
      .slice(0, 4)
      .forEach((entry) => {
        const key = `search_v6_${entry.term.toLowerCase()}`;
        if (getMemCache(key)) return;
        readCache<CachedSearch>(key).catch(() => {});
      });
  }, [isActiveSearchMode, trendingSuggestions.artists, trendingSuggestions.songs, recentEntries]);

  // Android hardware Back cleanly exits Active Search Mode back to Browse Categories
  useEffect(() => {
    if (!isActiveSearchMode) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      handleCancelSearch();
      return true;
    });
    return () => sub.remove();
  }, [isActiveSearchMode, handleCancelSearch]);

  // Smart Top Result ("Best Match") like Spotify & Apple Music
  const topResult = useMemo<
    | { kind: "artist"; artist: Artist }
    | { kind: "song"; song: Song }
    | null
  >(() => {
    if (!hasQuery || filter !== "All") return null;
    const nq = normKey(query);
    if (!nq) return null;

    const topArt = artists[0];
    const topSong = songs[0];

    if (topArt && topSong) {
      const na = normKey(topArt.name);
      const nt = normKey(topSong.title);
      const artistExact = na === nq || na.startsWith(nq);
      const songExact = nt === nq || nt.startsWith(nq);
      if (artistExact && !songExact) return { kind: "artist", artist: topArt };
      if (songExact && !artistExact) return { kind: "song", song: topSong };
      if (artistExact && songExact) {
        return na === nq ? { kind: "artist", artist: topArt } : { kind: "song", song: topSong };
      }
      return { kind: "song", song: topSong };
    }
    if (topArt) return { kind: "artist", artist: topArt };
    if (topSong) return { kind: "song", song: topSong };
    return null;
  }, [hasQuery, filter, query, artists, songs]);

  // Keep all matched songs in the Songs section (Spotify style) so the #1 song is always visible in Songs too
  const displayedSongs = songs;

  // Avoid duplicating the Top Result artist if it's the only artist
  const displayedArtists = useMemo(() => {
    if (filter === "All" && topResult?.kind === "artist") {
      return artists.slice(1);
    }
    return artists;
  }, [artists, filter, topResult]);

  const handleTrackPress = useCallback(
    (song: Song, isCurrent: boolean) => {
      tappedItemForQueryRef.current = latestQueryRef.current.toLowerCase();
      Keyboard.dismiss();
      if (isCurrent) togglePlayPause();
      else playSong(song, songsRef.current);
      setTimeout(() => saveRecentSong(song), 180);
    },
    [saveRecentSong, togglePlayPause, playSong]
  );

  const handleMorePress = useCallback(
    (song: Song) => {
      Keyboard.dismiss();
      openActionSheet(song);
    },
    [openActionSheet]
  );

  const handleArtistPress = useCallback(
    (art: { name: string; image?: string; imageUrl?: string; picture?: string }) => {
      tappedItemForQueryRef.current = latestQueryRef.current.toLowerCase();
      const pic = resolveUrl(art.image || art.imageUrl || art.picture);
      Keyboard.dismiss();
      router.push({ pathname: "/artist/[name]", params: { name: art.name, image: pic } });
      // Defer saving recent until after navigation starts so SearchScreen never re-renders/flashes Recent Searches before opening Artist Profile
      setTimeout(() => saveRecentArtist(art.name, pic), 320);
    },
    [saveRecentArtist, router]
  );

  const renderSongItem = useCallback(
    ({ item }: { item: Song }) => {
      const isCurrent = Boolean(currentSongId && String(item.id) === currentSongId);
      return (
        <SearchSongRow
          song={item}
          isCurrent={isCurrent}
          isPlaying={isCurrent && isPlaying}
          isOfflineSaved={downloadedIds.has(String(item.id))}
          fgColor={colors.fg}
          mutedColor={colors.muted}
          accentColor={colors.accent}
          surfaceAltColor={colors.surfaceAlt}
          borderColor={colors.border}
          onPress={handleTrackPress}
          onMore={handleMorePress}
        />
      );
    },
    [
      currentSongId,
      isPlaying,
      downloadedIds,
      colors.fg,
      colors.muted,
      colors.accent,
      colors.surfaceAlt,
      colors.border,
      handleTrackPress,
      handleMorePress,
    ]
  );

  const keyExtractor = useCallback((item: Song, idx: number) => `${item.id}-${idx}`, []);

  const showSongList = hasQuery && (filter === "All" || filter === "Songs");
  const isSettledForCurrent =
    hasQuery && !searching && settledQuery === query.trim().toLowerCase();
  const isSettledEmpty =
    isSettledForCurrent &&
    (filter === "Songs"
      ? songs.length === 0
      : songs.length === 0 && artists.length === 0);

  const listHeader = useMemo(
    () => (
      <View>
        {/* Monochrome Pill Filter Tabs when searching */}
        {hasQuery && (
          <View style={styles.filterRow}>
            {(["All", "Songs", "Artists"] as const).map((f) => {
              const active = filter === f;
              return (
                <Pressable
                  key={f}
                  hitSlop={6}
                  activeOpacity={0.6}
                  onPress={() => setFilter(f)}
                  style={[
                    styles.monoPill,
                    {
                      backgroundColor: active ? colors.fg : colors.surface,
                      borderColor: active ? colors.fg : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: active ? "800" : "600",
                      color: active ? (mode === "dark" ? "#080808" : "#ffffff") : colors.fg,
                      opacity: active ? 1 : 0.78,
                    }}
                  >
                    {f}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}

        {/* Top Result ("Best Match") Hero Row — Spotify / Apple Music style */}
        {hasQuery && filter === "All" && topResult && (
          <View style={styles.topResultSection}>
            <Text style={[styles.sectionTitle, { color: colors.fg }]}>Top Result</Text>
            {topResult.kind === "artist" ? (
              (() => {
                const art = topResult.artist;
                const pic = resolveUrl(art.image || art.imageUrl || art.picture);
                return (
                  <Pressable
                    onPress={() => handleArtistPress(art)}
                    style={[
                      styles.topResultCard,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    {pic ? (
                      <Image
                        source={{ uri: pic }}
                        style={[styles.topResultArtistImg, { backgroundColor: colors.surfaceAlt }]}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        transition={0}
                      />
                    ) : (
                      <View
                        style={[
                          styles.topResultArtistImg,
                          {
                            backgroundColor: colors.surfaceAlt,
                            alignItems: "center",
                            justifyContent: "center",
                          },
                        ]}
                      >
                        <Text style={{ color: colors.fg, fontSize: 18, fontWeight: "800" }}>
                          {art.name.slice(0, 2).toUpperCase()}
                        </Text>
                      </View>
                    )}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={[styles.topResultTitle, { color: colors.fg }]}>
                        {art.name}
                      </Text>
                      <Text numberOfLines={1} style={[styles.topResultSub, { color: colors.muted }]}>
                        Artist{art.listeners ? ` · ${art.listeners}` : ""}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={colors.muted} />
                  </Pressable>
                );
              })()
            ) : (
              (() => {
                const song = topResult.song;
                const cover = resolveUrl(song.coverUrl);
                const isCurrent = Boolean(currentSongId && String(song.id) === currentSongId);
                const playingNow = isCurrent && isPlaying;
                return (
                  <Pressable
                    onPress={() => handleTrackPress(song, isCurrent)}
                    style={[
                      styles.topResultCard,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <View style={styles.topResultSongArtWrap}>
                      {cover ? (
                        <Image
                          source={{ uri: cover }}
                          style={[styles.topResultSongImg, { backgroundColor: colors.surfaceAlt }]}
                          contentFit="cover"
                          cachePolicy="memory-disk"
                          transition={0}
                        />
                      ) : (
                        <View
                          style={[styles.topResultSongImg, { backgroundColor: colors.surfaceAlt }]}
                        />
                      )}
                      {isCurrent && (
                        <View style={styles.artPlayingOverlay}>
                          <PlayingBars playing={playingNow} color="#ffffff" />
                        </View>
                      )}
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.topResultTitle,
                          { color: isCurrent ? colors.accent : colors.fg },
                        ]}
                      >
                        {song.title}
                      </Text>
                      <Text numberOfLines={1} style={[styles.topResultSub, { color: colors.muted }]}>
                        Song · {song.artist}
                      </Text>
                    </View>
                    <Pressable
                      onPress={(e) => {
                        e.stopPropagation();
                        handleTrackPress(song, isCurrent);
                      }}
                      hitSlop={8}
                      style={[styles.topPlayBtn, { backgroundColor: colors.accent }]}
                    >
                      <Ionicons
                        name={playingNow ? "pause" : "play"}
                        size={17}
                        color="#ffffff"
                        style={playingNow ? undefined : { marginLeft: 2 }}
                      />
                    </Pressable>
                    <Pressable
                      onPress={(e) => {
                        e.stopPropagation();
                        handleMorePress(song);
                      }}
                      hitSlop={10}
                      style={styles.moreBtn}
                    >
                      <Ionicons name="ellipsis-horizontal" size={18} color={colors.muted} />
                    </Pressable>
                  </Pressable>
                );
              })()
            )}
          </View>
        )}

        {/* Artists Section */}
        {hasQuery &&
          (filter === "All" || filter === "Artists") &&
          displayedArtists.length > 0 && (
            <View style={{ marginBottom: 16 }}>
              <Text style={[styles.sectionTitle, { color: colors.fg, paddingHorizontal: 16 }]}>
                Artists
              </Text>
              {filter === "All" ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  overScrollMode="never"
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{ gap: 14, paddingHorizontal: 16 }}
                >
                  {displayedArtists.slice(0, 8).map((art, idx) => {
                    const pic = resolveUrl(art.image || art.imageUrl || art.picture);
                    return (
                      <Pressable
                        key={`${art.name}-${idx}`}
                        onPress={() => handleArtistPress(art)}
                        style={styles.artistCircleCard}
                      >
                        {pic ? (
                          <Image
                            source={{ uri: pic }}
                            style={[styles.artistCircleImg, { backgroundColor: colors.surfaceAlt }]}
                            contentFit="cover"
                            cachePolicy="memory-disk"
                            transition={0}
                          />
                        ) : (
                          <View
                            style={[
                              styles.artistCircleImg,
                              {
                                backgroundColor: colors.surfaceAlt,
                                alignItems: "center",
                                justifyContent: "center",
                              },
                            ]}
                          >
                            <Text style={{ color: colors.fg, fontSize: 18, fontWeight: "800" }}>
                              {art.name.slice(0, 2).toUpperCase()}
                            </Text>
                          </View>
                        )}
                        <Text
                          numberOfLines={1}
                          style={[styles.artistCircleName, { color: colors.fg }]}
                        >
                          {art.name}
                        </Text>
                        <Text
                          numberOfLines={1}
                          style={[styles.artistCircleSub, { color: colors.muted }]}
                        >
                          Artist
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              ) : (
                <View>
                  {displayedArtists.map((art, idx) => {
                    const pic = resolveUrl(art.image || art.imageUrl || art.picture);
                    return (
                      <View key={`${art.name}-${idx}`}>
                        <Pressable
                          onPress={() => handleArtistPress(art)}
                          style={styles.artistRow}
                        >
                          {pic ? (
                            <Image
                              source={{ uri: pic }}
                              style={[styles.artistRowImg, { backgroundColor: colors.surfaceAlt }]}
                              contentFit="cover"
                              cachePolicy="memory-disk"
                              transition={0}
                            />
                          ) : (
                            <View
                              style={[
                                styles.artistRowImg,
                                {
                                  backgroundColor: colors.surfaceAlt,
                                  alignItems: "center",
                                  justifyContent: "center",
                                },
                              ]}
                            >
                              <Text style={{ color: colors.fg, fontWeight: "800" }}>
                                {art.name.slice(0, 2).toUpperCase()}
                              </Text>
                            </View>
                          )}
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text
                              numberOfLines={1}
                              style={[styles.songTitle, { color: colors.fg }]}
                            >
                              {art.name}
                            </Text>
                            <Text
                              numberOfLines={1}
                              style={[styles.songSub, { color: colors.muted }]}
                            >
                              Artist{art.listeners ? ` · ${art.listeners}` : ""}
                            </Text>
                          </View>
                          <Ionicons name="chevron-forward" size={18} color={colors.muted} />
                        </Pressable>
                        <View style={[styles.rowDivider, { backgroundColor: colors.border }]} />
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          )}

        {hasQuery &&
          filter === "Artists" &&
          !searching &&
          settledQuery === query.trim().toLowerCase() &&
          artists.length === 0 && (
            <Text style={{ color: colors.muted, fontSize: 13, textAlign: "center", marginTop: 32 }}>
              No artists found for &ldquo;{query.trim()}&rdquo;.
            </Text>
          )}

        {/* Songs Heading */}
        {showSongList && displayedSongs.length > 0 && (
          <Text style={[styles.sectionTitle, { color: colors.fg, paddingHorizontal: 16 }]}>
            Songs
          </Text>
        )}

        {/* Active Search Mode with Empty Query -> Recent Searches + Trending Searches stacked cleanly */}
        {!hasQuery && isActiveSearchMode && (
          <View style={{ paddingTop: 4 }}>
            {recentEntries.length > 0 && (
              <View style={{ marginBottom: 18 }}>
                <View style={styles.recentHeader}>
                  <Text style={[styles.sectionTitle, { color: colors.fg, marginBottom: 0 }]}>
                    Recent Searches
                  </Text>
                  <Pressable onPress={clearAllRecent} hitSlop={8}>
                    <Text style={{ color: colors.accent, fontSize: 13, fontWeight: "700" }}>
                      Clear
                    </Text>
                  </Pressable>
                </View>
                {recentEntries.map((entry) => {
                  if (entry.type === "artist") {
                    const pic = resolveUrl(entry.image);
                    return (
                      <View key={entry.key}>
                        <Pressable
                          onPress={() => handleArtistPress({ name: entry.name, image: pic })}
                          style={styles.recentRow}
                        >
                          {pic ? (
                            <Image
                              source={{ uri: pic }}
                              style={[styles.recentArtistImg, { backgroundColor: colors.surfaceAlt }]}
                              contentFit="cover"
                              cachePolicy="memory-disk"
                              transition={0}
                            />
                          ) : (
                            <View
                              style={[
                                styles.recentArtistImg,
                                {
                                  backgroundColor: colors.surfaceAlt,
                                  alignItems: "center",
                                  justifyContent: "center",
                                },
                              ]}
                            >
                              <Text style={{ color: colors.fg, fontSize: 14, fontWeight: "800" }}>
                                {entry.name.slice(0, 2).toUpperCase()}
                              </Text>
                            </View>
                          )}
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text numberOfLines={1} style={[styles.songTitle, { color: colors.fg }]}>
                              {entry.name}
                            </Text>
                            <Text numberOfLines={1} style={[styles.songSub, { color: colors.muted }]}>
                              Artist
                            </Text>
                          </View>
                          <Pressable
                            onPress={(e) => {
                              e.stopPropagation();
                              removeRecentEntry(entry.key);
                            }}
                            hitSlop={10}
                            style={styles.recentRemoveBtn}
                          >
                            <Ionicons name="close" size={17} color={colors.muted} />
                          </Pressable>
                        </Pressable>
                        <View style={[styles.rowDivider, { backgroundColor: colors.border }]} />
                      </View>
                    );
                  }

                  if (entry.type === "song") {
                    const cover = resolveUrl(entry.song.coverUrl);
                    const isCurrent = Boolean(
                      currentSongId && String(entry.song.id) === currentSongId
                    );
                    return (
                      <View key={entry.key}>
                        <Pressable
                          onPress={() => {
                            Keyboard.dismiss();
                            if (isCurrent) togglePlayPause();
                            else playSong(entry.song, [entry.song]);
                          }}
                          style={styles.recentRow}
                        >
                          <View style={styles.songArtWrap}>
                            {cover ? (
                              <Image
                                source={{ uri: cover }}
                                style={[styles.recentSongImg, { backgroundColor: colors.surfaceAlt }]}
                                contentFit="cover"
                                cachePolicy="memory-disk"
                                transition={0}
                              />
                            ) : (
                              <View
                                style={[styles.recentSongImg, { backgroundColor: colors.surfaceAlt }]}
                              />
                            )}
                            {isCurrent && (
                              <View style={styles.artPlayingOverlay}>
                                <PlayingBars playing={isPlaying} color="#ffffff" />
                              </View>
                            )}
                          </View>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text
                              numberOfLines={1}
                              style={[
                                styles.songTitle,
                                { color: isCurrent ? colors.accent : colors.fg },
                              ]}
                            >
                              {entry.song.title}
                            </Text>
                            <Text numberOfLines={1} style={[styles.songSub, { color: colors.muted }]}>
                              Song · {entry.song.artist}
                            </Text>
                          </View>
                          <Pressable
                            onPress={(e) => {
                              e.stopPropagation();
                              removeRecentEntry(entry.key);
                            }}
                            hitSlop={10}
                            style={styles.recentRemoveBtn}
                          >
                            <Ionicons name="close" size={17} color={colors.muted} />
                          </Pressable>
                        </Pressable>
                        <View style={[styles.rowDivider, { backgroundColor: colors.border }]} />
                      </View>
                    );
                  }

                  return (
                    <View key={entry.key}>
                      <Pressable
                        onPress={() => selectPresetQuery(entry.term, false)}
                        style={styles.recentRow}
                      >
                        <View
                          style={[
                            styles.recentQueryIcon,
                            { backgroundColor: colors.surfaceAlt },
                          ]}
                        >
                          <Ionicons name="time-outline" size={18} color={colors.muted} />
                        </View>
                        <Text
                          numberOfLines={1}
                          style={[styles.songTitle, { color: colors.fg, flex: 1 }]}
                        >
                          {entry.term}
                        </Text>
                        <Pressable
                          onPress={(e) => {
                            e.stopPropagation();
                            removeRecentEntry(entry.key);
                          }}
                          hitSlop={10}
                          style={styles.recentRemoveBtn}
                        >
                          <Ionicons name="close" size={17} color={colors.muted} />
                        </Pressable>
                      </Pressable>
                      <View style={[styles.rowDivider, { backgroundColor: colors.border }]} />
                    </View>
                  );
                })}
              </View>
            )}

            {(trendingSuggestions.artists.length > 0 || trendingSuggestions.songs.length > 0) ? (
              <View>
                <Text style={[styles.sectionTitle, { color: colors.fg, paddingHorizontal: 16 }]}>
                  Trending Searches
                </Text>
                {trendingSuggestions.artists.map((art, idx) => {
                  const pic = resolveUrl(art.image || art.imageUrl || art.picture);
                  return (
                    <View key={`trend-art-${art.name}-${idx}`}>
                      <Pressable
                        onPress={() => handleArtistPress(art)}
                        style={styles.recentRow}
                      >
                        {pic ? (
                          <Image
                            source={{ uri: pic }}
                            style={[styles.recentArtistImg, { backgroundColor: colors.surfaceAlt }]}
                            contentFit="cover"
                            cachePolicy="memory-disk"
                            transition={0}
                          />
                        ) : (
                          <View
                            style={[
                              styles.recentArtistImg,
                              {
                                backgroundColor: colors.surfaceAlt,
                                alignItems: "center",
                                justifyContent: "center",
                              },
                            ]}
                          >
                            <Text style={{ color: colors.fg, fontSize: 14, fontWeight: "800" }}>
                              {art.name.slice(0, 2).toUpperCase()}
                            </Text>
                          </View>
                        )}
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text numberOfLines={1} style={[styles.songTitle, { color: colors.fg }]}>
                            {art.name}
                          </Text>
                          <Text numberOfLines={1} style={[styles.songSub, { color: colors.muted }]}>
                            Artist{art.listeners ? ` · ${art.listeners}` : ""}
                          </Text>
                        </View>
                        <Ionicons name="trending-up" size={16} color={colors.muted} />
                      </Pressable>
                      <View style={[styles.rowDivider, { backgroundColor: colors.border }]} />
                    </View>
                  );
                })}
                {trendingSuggestions.songs.map((song, idx) => {
                  const cover = resolveUrl(song.coverUrl);
                  const isCurrent = Boolean(currentSongId && String(song.id) === currentSongId);
                  return (
                    <View key={`trend-song-${song.id}-${idx}`}>
                      <Pressable
                        onPress={() => {
                          Keyboard.dismiss();
                          if (isCurrent) togglePlayPause();
                          else playSong(song, trendingSuggestions.songs);
                          setTimeout(() => saveRecentSong(song), 320);
                        }}
                        style={styles.recentRow}
                      >
                        <View style={styles.songArtWrap}>
                          {cover ? (
                            <Image
                              source={{ uri: cover }}
                              style={[styles.recentSongImg, { backgroundColor: colors.surfaceAlt }]}
                              contentFit="cover"
                              cachePolicy="memory-disk"
                              transition={0}
                            />
                          ) : (
                            <View
                              style={[styles.recentSongImg, { backgroundColor: colors.surfaceAlt }]}
                            />
                          )}
                          {isCurrent && (
                            <View style={styles.artPlayingOverlay}>
                              <PlayingBars playing={isPlaying} color="#ffffff" />
                            </View>
                          )}
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.songTitle,
                              { color: isCurrent ? colors.accent : colors.fg },
                            ]}
                          >
                            {song.title}
                          </Text>
                          <Text numberOfLines={1} style={[styles.songSub, { color: colors.muted }]}>
                            Song · {song.artist}
                          </Text>
                        </View>
                        <Ionicons name="trending-up" size={16} color={colors.muted} />
                      </Pressable>
                      <View style={[styles.rowDivider, { backgroundColor: colors.border }]} />
                    </View>
                  );
                })}
              </View>
            ) : recentEntries.length === 0 ? (
              <Pressable
                onPress={handleCancelSearch}
                activeOpacity={1}
                style={styles.emptyFocusWrap}
              >
                <Ionicons name="search-outline" size={38} color={colors.muted} />
                <Text style={[styles.emptyFocusTitle, { color: colors.fg }]}>
                  Play what you love
                </Text>
                <Text style={[styles.emptyFocusSub, { color: colors.muted }]}>
                  Search for artists, songs, or genres.
                </Text>
              </Pressable>
            ) : null}
          </View>
        )}

        {/* Idle Browse Mode -> Browse Categories Grid */}
        {!hasQuery && !isActiveSearchMode && (
          <View style={{ paddingHorizontal: 16 }}>
            <Text style={[styles.sectionTitle, { color: colors.fg }]}>Browse Categories</Text>
            <View style={styles.catGrid}>
              {categories.map((cat, idx) => {
                const img = resolveUrl(cat.image || cat.imageUrl || cat.coverUrl);
                return (
                  <Pressable
                    key={`${cat.name}-${idx}`}
                    onPress={() => selectPresetQuery(cat.name, true)}
                    style={[
                      styles.catCard,
                      { width: catCardWidth, backgroundColor: colors.surfaceAlt },
                    ]}
                  >
                    {img ? (
                      <Image
                        source={{ uri: img }}
                        style={StyleSheet.absoluteFill}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        transition={0}
                      />
                    ) : null}
                    <LinearGradient
                      colors={["transparent", "rgba(0,0,0,0.78)"]}
                      style={StyleSheet.absoluteFill}
                    />
                    <Text numberOfLines={2} style={styles.catTitle}>
                      {cat.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}
      </View>
    ),
    [
      hasQuery,
      isActiveSearchMode,
      filter,
      topResult,
      displayedArtists,
      displayedSongs.length,
      artists.length,
      searching,
      settledQuery,
      query,
      recentEntries,
      trendingSuggestions,
      categories,
      catCardWidth,
      currentSongId,
      isPlaying,
      colors,
      mode,
      handleArtistPress,
      handleTrackPress,
      handleMorePress,
      handleCancelSearch,
      saveRecentSong,
      clearAllRecent,
      removeRecentEntry,
      selectPresetQuery,
      togglePlayPause,
      playSong,
    ]
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* Fixed Search Header — full-width bar with clean Android back icon when active (no Cancel button, zero spinner) */}
      <View style={{ paddingTop: insets.top + 10, paddingHorizontal: 16 }}>
        {!isActiveSearchMode && (
          <Text style={[styles.heading, { color: colors.fg }]}>Search</Text>
        )}

        <View style={styles.searchBarRow}>
          <View
            style={[
              styles.searchBox,
              {
                backgroundColor: colors.surface,
                borderColor: isActiveSearchMode ? colors.accent : colors.border,
              },
            ]}
          >
            {isActiveSearchMode ? (
              <Pressable onPress={handleCancelSearch} hitSlop={10} activeOpacity={0.55}>
                <Ionicons name="arrow-back" size={20} color={colors.fg} />
              </Pressable>
            ) : (
              <Ionicons name="search" size={18} color={colors.muted} />
            )}
            <TextInput
              ref={inputRef}
              value={query}
              onFocus={() => setSearchFocused(true)}
              onChangeText={(text) => {
                setQuery(text);
                if (!searchFocused) setSearchFocused(true);
              }}
              onSubmitEditing={() => {
                Keyboard.dismiss();
                executeSearch(query, true);
              }}
              placeholder="Search songs, artists, albums..."
              placeholderTextColor={colors.muted}
              style={[styles.input, { color: colors.fg }]}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
            />
            {query.length > 0 ? (
              <Pressable onPress={handleClearInput} hitSlop={10} activeOpacity={0.55}>
                <Ionicons name="close-circle" size={18} color={colors.muted} />
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>

      <FlatList
        data={showSongList ? displayedSongs : []}
        renderItem={renderSongItem}
        keyExtractor={keyExtractor}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          isSettledEmpty ? (
            <View style={styles.emptyFocusWrap}>
              <Ionicons name="search-outline" size={38} color={colors.muted} />
              <Text style={[styles.emptyFocusTitle, { color: colors.fg }]}>
                No results found
              </Text>
              <Text style={[styles.emptyFocusSub, { color: colors.muted }]}>
                Try searching a different song title or artist name.
              </Text>
            </View>
          ) : undefined
        }
        contentContainerStyle={{
          flexGrow: 1,
          paddingBottom:
            keyboardHeight > 0
              ? keyboardHeight + 28
              : insets.bottom + (currentSong ? 132 : 68),
        }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        overScrollMode="never"
        showsVerticalScrollIndicator={false}
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        windowSize={7}
        removeClippedSubviews
      />
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 28, fontWeight: "800", letterSpacing: -0.5, marginBottom: 12 },
  searchBarRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 12,
  },
  searchBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 13,
    height: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  input: { flex: 1, fontSize: 14.5 },
  filterRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 14,
    paddingTop: 2,
    paddingHorizontal: 16,
  },
  monoPill: {
    height: 32,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  topResultSection: {
    paddingHorizontal: 16,
    marginBottom: 18,
  },
  topResultCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  topResultArtistImg: {
    width: 58,
    height: 58,
    borderRadius: 29,
  },
  topResultSongArtWrap: {
    position: "relative",
    width: 58,
    height: 58,
    borderRadius: 10,
    overflow: "hidden",
  },
  topResultSongImg: {
    width: 58,
    height: 58,
    borderRadius: 10,
  },
  topResultTitle: {
    fontSize: 16,
    fontWeight: "800",
    letterSpacing: -0.2,
  },
  topResultSub: {
    fontSize: 12.5,
    marginTop: 3,
  },
  topPlayBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  recentHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  recentRow: {
    height: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
  },
  recentArtistImg: {
    width: 46,
    height: 46,
    borderRadius: 23,
  },
  recentSongImg: {
    width: 46,
    height: 46,
    borderRadius: 9,
  },
  recentQueryIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
  },
  recentRemoveBtn: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyFocusWrap: {
    flex: 1,
    minHeight: 280,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
    gap: 6,
  },
  emptyFocusTitle: {
    fontSize: 16,
    fontWeight: "800",
    marginTop: 4,
  },
  emptyFocusSub: {
    fontSize: 13,
    textAlign: "center",
  },
  sectionTitle: { fontSize: 19, fontWeight: "800", letterSpacing: -0.3, marginBottom: 10 },
  artistCircleCard: { width: 86, alignItems: "center" },
  artistCircleImg: { width: 80, height: 80, borderRadius: 40, marginBottom: 6 },
  artistCircleName: { fontSize: 13, fontWeight: "700", textAlign: "center" },
  artistCircleSub: { fontSize: 11, marginTop: 1 },
  artistRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 9,
    paddingHorizontal: 16,
  },
  artistRowImg: { width: 48, height: 48, borderRadius: 24 },
  songRow: {
    height: ROW_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
  },
  songArtWrap: {
    position: "relative",
    width: 46,
    height: 46,
    borderRadius: 9,
    overflow: "hidden",
  },
  songArt: { width: 46, height: 46, borderRadius: 9 },
  artPlayingOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.62)",
    alignItems: "center",
    justifyContent: "center",
  },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 74,
  },
  songTitle: { fontSize: 14, fontWeight: "700" },
  songSubRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 2,
  },
  songSub: { fontSize: 12, flexShrink: 1 },
  durText: { fontSize: 12, fontVariant: ["tabular-nums"], marginHorizontal: 2 },
  moreBtn: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
  catGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  catCard: {
    height: 110,
    borderRadius: 14,
    overflow: "hidden",
    padding: 12,
    justifyContent: "flex-end",
  },
  catTitle: { color: "#ffffff", fontSize: 14, fontWeight: "800", zIndex: 2 },
});
