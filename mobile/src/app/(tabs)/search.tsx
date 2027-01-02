import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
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
import { prewarmTracks, usePlayer } from "@/context/player-context";
import { PlayingBars } from "@/components/playing-bars";
import { Tap as Pressable } from "@/components/tap";
import { Artist, CategoryItem, FeedData, Song } from "@/types/api";

const RECENT_KEY = "av_mobile_recent_searches";
const ROW_HEIGHT = 62;

interface CachedSearch {
  songs: Song[];
  artists: Artist[];
}

interface SearchSongRowProps {
  song: Song;
  isCurrent: boolean;
  isPlaying: boolean;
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
          <Text numberOfLines={1} style={[styles.songSub, { color: mutedColor }]}>
            {song.artist}
          </Text>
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
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { q: initialQ } = useLocalSearchParams<{ q?: string }>();
  const { currentSong, isPlaying, playSong, togglePlayPause, openActionSheet } = usePlayer();

  const [query, setQuery] = useState(initialQ || "");
  const [filter, setFilter] = useState<"All" | "Songs" | "Artists">("All");
  const [songs, setSongs] = useState<Song[]>([]);
  const [artists, setArtists] = useState<Artist[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>(
    () => getMemCache<CategoryItem[]>("categories") || []
  );
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [searching, setSearching] = useState(false);
  const searchSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const lastImmediateQueryRef = useRef("");
  const songsRef = useRef<Song[]>(songs);
  songsRef.current = songs;

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (typeof initialQ === "string" && initialQ.trim()) {
      setQuery(initialQ);
    }
  }, [initialQ]);

  const saveRecentSearch = useCallback((term: string) => {
    const clean = term.trim();
    if (clean.length < 2) return;
    setRecentSearches((prev) => {
      const next = [clean, ...prev.filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
      AsyncStorage.setItem(RECENT_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  // Instant 0ms local matches from already-cached feed & top artists while live search runs
  const getInstantLocalMatches = useCallback((clean: string): CachedSearch => {
    const q = clean.toLowerCase();
    const feed = getMemCache<FeedData>("home_feed");
    const cachedArtists = getMemCache<Artist[]>("top_artists") || [];
    const pool = [
      ...(feed?.popular || []),
      ...(feed?.recommended || []),
      ...(feed?.new_releases || []),
    ];
    const seen = new Set<string>();
    const localSongs: Song[] = [];
    for (const s of pool) {
      if (!s?.id || seen.has(String(s.id))) continue;
      if (
        s.title.toLowerCase().includes(q) ||
        s.artist.toLowerCase().includes(q) ||
        (s.album || "").toLowerCase().includes(q)
      ) {
        seen.add(String(s.id));
        localSongs.push(s);
        if (localSongs.length >= 15) break;
      }
    }
    const localArtists = cachedArtists.filter((a) => a.name.toLowerCase().includes(q));
    return { songs: localSongs, artists: localArtists };
  }, []);

  const executeSearch = useCallback(
    async (raw: string, shouldSaveRecent = false) => {
      const clean = raw.trim();
      if (!clean) {
        abortRef.current?.abort();
        setSongs([]);
        setArtists([]);
        setSearching(false);
        return;
      }

      const cacheKey = `search_v1_${clean.toLowerCase()}`;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const mySeq = ++searchSeqRef.current;

      const memHit = getMemCache<CachedSearch>(cacheKey);
      let hasInstantContent = false;
      if (memHit) {
        setSongs(memHit.songs);
        setArtists(memHit.artists);
        setSearching(false);
        hasInstantContent = true;
        if (memHit.songs.length > 0) prewarmTracks(memHit.songs, 8);
      } else {
        // Show instant local matches immediately (0ms) so screen never blanks out
        const local = getInstantLocalMatches(clean);
        if (local.songs.length > 0 || local.artists.length > 0) {
          setSongs(local.songs);
          setArtists(local.artists);
          hasInstantContent = true;
          if (local.songs.length > 0) prewarmTracks(local.songs, 6);
        }
        // Also hydrate disk search cache (~5ms)
        readCache<CachedSearch>(cacheKey).then((diskHit) => {
          if (diskHit && mySeq === searchSeqRef.current) {
            setSongs(diskHit.songs);
            setArtists(diskHit.artists);
            setSearching(false);
            if (diskHit.songs.length > 0) prewarmTracks(diskHit.songs, 8);
          }
        });
      }

      if (!hasInstantContent) setSearching(true);
      try {
        const res = await api.get<{ songs?: Song[]; artists?: Artist[] }>("/music/search", {
          params: { q: clean, limit: 35 },
          signal: controller.signal,
        });
        if (mySeq !== searchSeqRef.current) return;
        const foundSongs = Array.isArray(res.data?.songs) ? res.data.songs : [];
        const foundArtists = Array.isArray(res.data?.artists) ? res.data.artists : [];
        setSongs(foundSongs);
        setArtists(foundArtists);
        writeCache(cacheKey, { songs: foundSongs, artists: foundArtists });
        // Pre-warm top 8 searched songs in backend RAM for instant playback
        if (foundSongs.length > 0) prewarmTracks(foundSongs, 8);
        // Prefetch top 2 matched artists into cache for 0ms Artist Profile open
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
          saveRecentSearch(clean);
        }
      } catch {
        if (mySeq !== searchSeqRef.current || controller.signal.aborted) return;
      } finally {
        if (mySeq === searchSeqRef.current) {
          setSearching(false);
        }
      }
    },
    [saveRecentSearch, getInstantLocalMatches]
  );

  useEffect(() => {
    AsyncStorage.getItem(RECENT_KEY)
      .then((raw) => {
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) setRecentSearches(parsed);
        }
      })
      .catch(() => {});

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
  }, []);

  // Silently prefetch top 6 visible Browse Categories into cache so tapping a category is 0ms instant!
  useEffect(() => {
    if (!categories.length) return;
    const t = setTimeout(() => {
      categories.slice(0, 6).forEach((cat) => {
        const name = (cat?.name || "").trim();
        if (!name) return;
        const key = `search_v1_${name.toLowerCase()}`;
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
    if (categories.length > 0) {
      prefetchImages(
        categories.slice(0, 16).map((c) => c.image || c.imageUrl || c.coverUrl),
        16
      );
    }
  }, [categories]);

  const selectPresetQuery = useCallback(
    (term: string, shouldSave: boolean) => {
      const clean = term.trim();
      lastImmediateQueryRef.current = clean;
      setQuery(clean);
      executeSearch(clean, shouldSave);
    },
    [executeSearch]
  );

  useEffect(() => {
    const clean = query.trim();
    if (!clean) {
      lastImmediateQueryRef.current = "";
      abortRef.current?.abort();
      searchSeqRef.current += 1;
      setSongs([]);
      setArtists([]);
      setSearching(false);
      return;
    }

    // Skip duplicate debounced fetch when triggered immediately by Category / Recent tap
    if (lastImmediateQueryRef.current === clean) {
      lastImmediateQueryRef.current = "";
      return;
    }

    // Immediate RAM cache hit or local pre-filter with 0ms delay
    const memHit = getMemCache<CachedSearch>(`search_v1_${clean.toLowerCase()}`);
    if (memHit) {
      setSongs(memHit.songs);
      setArtists(memHit.artists);
      setSearching(false);
      if (memHit.songs.length > 0) prewarmTracks(memHit.songs, 8);
    }

    const timer = setTimeout(() => {
      executeSearch(clean, false);
    }, 140);

    return () => clearTimeout(timer);
  }, [query, executeSearch]);

  const currentSongId = currentSong ? String(currentSong.id) : "";
  const hasQuery = query.trim().length > 0;

  const handleTrackPress = useCallback(
    (song: Song, isCurrent: boolean) => {
      saveRecentSearch(query);
      Keyboard.dismiss();
      if (isCurrent) togglePlayPause();
      else playSong(song, songsRef.current);
    },
    [query, saveRecentSearch, togglePlayPause, playSong]
  );

  const handleMorePress = useCallback(
    (song: Song) => {
      Keyboard.dismiss();
      openActionSheet(song);
    },
    [openActionSheet]
  );

  const renderSongItem = useCallback(
    ({ item }: { item: Song }) => {
      const isCurrent = Boolean(currentSongId && String(item.id) === currentSongId);
      return (
        <View style={{ paddingHorizontal: 16 }}>
          <SearchSongRow
            song={item}
            isCurrent={isCurrent}
            isPlaying={isCurrent && isPlaying}
            fgColor={colors.fg}
            mutedColor={colors.muted}
            accentColor={colors.accent}
            surfaceAltColor={colors.surfaceAlt}
            borderColor={colors.border}
            onPress={handleTrackPress}
            onMore={handleMorePress}
          />
        </View>
      );
    },
    [
      currentSongId,
      isPlaying,
      colors.fg,
      colors.muted,
      colors.accent,
      colors.surfaceAlt,
      handleTrackPress,
      handleMorePress,
    ]
  );

  const keyExtractor = useCallback((item: Song, idx: number) => `${item.id}-${idx}`, []);

  const showSongList = hasQuery && (filter === "All" || filter === "Songs");

  const listHeader = useMemo(
    () => (
      <View style={{ paddingHorizontal: 16 }}>
        {/* Minimal Capsule Filter Tabs when searching */}
        {hasQuery && (
          <View style={styles.filterRow}>
            {(["All", "Songs", "Artists"] as const).map((f) => {
              const active = filter === f;
              return (
                <Pressable
                  key={f}
                  hitSlop={8}
                  activeOpacity={0.6}
                  onPress={() => setFilter(f)}
                  style={styles.filterTabItem}
                >
                  <Text
                    style={{
                      fontSize: 14,
                      fontWeight: active ? "800" : "600",
                      color: active ? colors.fg : colors.muted,
                    }}
                  >
                    {f}
                  </Text>
                  <View
                    style={[
                      styles.filterCapsule,
                      { backgroundColor: active ? colors.accent : "transparent" },
                    ]}
                  />
                </Pressable>
              );
            })}
          </View>
        )}

        {/* Desktop-Matched Artists Section */}
        {hasQuery && (filter === "All" || filter === "Artists") && artists.length > 0 && (
          <View style={{ marginBottom: 18 }}>
            <Text style={[styles.sectionTitle, { color: colors.fg }]}>Artists</Text>
            {filter === "All" ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                overScrollMode="never"
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ gap: 16 }}
              >
                {artists.slice(0, 8).map((art, idx) => {
                  const pic = resolveUrl(art.image || art.imageUrl || art.picture);
                  return (
                    <Pressable
                      key={`${art.name}-${idx}`}
                      onPress={() => {
                        saveRecentSearch(query);
                        Keyboard.dismiss();
                        router.push({ pathname: "/artist/[name]", params: { name: art.name, image: pic } });
                      }}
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
                            { backgroundColor: colors.surfaceAlt, alignItems: "center", justifyContent: "center" },
                          ]}
                        >
                          <Text style={{ color: colors.fg, fontSize: 18, fontWeight: "800" }}>
                            {art.name.slice(0, 2).toUpperCase()}
                          </Text>
                        </View>
                      )}
                      <Text numberOfLines={1} style={[styles.artistCircleName, { color: colors.fg }]}>
                        {art.name}
                      </Text>
                      <Text numberOfLines={1} style={[styles.artistCircleSub, { color: colors.muted }]}>
                        Artist
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : (
              <View style={{ gap: 4 }}>
                {artists.map((art, idx) => {
                  const pic = resolveUrl(art.image || art.imageUrl || art.picture);
                  return (
                    <Pressable
                      key={`${art.name}-${idx}`}
                      onPress={() => {
                        saveRecentSearch(query);
                        Keyboard.dismiss();
                        router.push({ pathname: "/artist/[name]", params: { name: art.name, image: pic } });
                      }}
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
                            { backgroundColor: colors.surfaceAlt, alignItems: "center", justifyContent: "center" },
                          ]}
                        >
                          <Text style={{ color: colors.fg, fontWeight: "800" }}>
                            {art.name.slice(0, 2).toUpperCase()}
                          </Text>
                        </View>
                      )}
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text numberOfLines={1} style={[styles.songTitle, { color: colors.fg }]}>
                          {art.name}
                        </Text>
                        <Text style={[styles.songSub, { color: colors.muted }]}>Artist</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={colors.muted} />
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        )}

        {hasQuery && filter === "Artists" && !searching && artists.length === 0 && (
          <Text style={{ color: colors.muted, fontSize: 13, textAlign: "center", marginTop: 28 }}>
            No artists found for &ldquo;{query}&rdquo;.
          </Text>
        )}

        {/* Songs Heading */}
        {showSongList && songs.length > 0 && (
          <Text style={[styles.sectionTitle, { color: colors.fg }]}>Songs</Text>
        )}

        {/* Empty Query: Recent Searches + Browse Categories */}
        {!hasQuery && (
          <>
            {recentSearches.length > 0 && (
              <View style={{ marginBottom: 18 }}>
                <View style={styles.recentHeader}>
                  <Text style={[styles.subHeading, { color: colors.muted }]}>RECENT SEARCHES</Text>
                  <Pressable
                    onPress={() => {
                      setRecentSearches([]);
                      AsyncStorage.removeItem(RECENT_KEY).catch(() => {});
                    }}
                    hitSlop={8}
                  >
                    <Text style={{ color: colors.accent, fontSize: 12, fontWeight: "700" }}>Clear</Text>
                  </Pressable>
                </View>
                <View style={styles.recentWrap}>
                  {recentSearches.map((term) => (
                    <Pressable
                      key={term}
                      onPress={() => selectPresetQuery(term, false)}
                      style={[
                        styles.pill,
                        { backgroundColor: colors.surface, borderColor: colors.border },
                      ]}
                    >
                      <Text style={{ color: colors.fg, fontSize: 12, fontWeight: "600" }}>{term}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}

            <Text style={[styles.sectionTitle, { color: colors.fg }]}>Browse Categories</Text>
            <View style={styles.catGrid}>
              {categories.map((cat, idx) => {
                const img = resolveUrl(cat.image || cat.imageUrl || cat.coverUrl);
                return (
                  <Pressable
                    key={`${cat.name}-${idx}`}
                    onPress={() => selectPresetQuery(cat.name, true)}
                    style={[styles.catCard, { backgroundColor: colors.surfaceAlt }]}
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
                      colors={["transparent", "rgba(0,0,0,0.75)"]}
                      style={StyleSheet.absoluteFill}
                    />
                    <Text numberOfLines={2} style={styles.catTitle}>
                      {cat.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </>
        )}
      </View>
    ),
    [
      hasQuery,
      filter,
      artists,
      searching,
      query,
      showSongList,
      songs.length,
      recentSearches,
      categories,
      colors,
      saveRecentSearch,
      router,
      selectPresetQuery,
    ]
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* Fixed Search Header so TextInput never loses focus when list updates */}
      <View style={{ paddingTop: insets.top + 10, paddingHorizontal: 16 }}>
        <Text style={[styles.heading, { color: colors.fg }]}>Search</Text>

        <View
          style={[
            styles.searchBox,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Ionicons name="search" size={18} color={colors.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => {
              Keyboard.dismiss();
              executeSearch(query, true);
            }}
            placeholder="Search songs, artists, albums..."
            placeholderTextColor={colors.muted}
            style={[styles.input, { color: colors.fg }]}
            returnKeyType="search"
          />
          {query.length > 0 ? (
            <Pressable onPress={() => setQuery("")} hitSlop={10} activeOpacity={0.55}>
              <Ionicons name="close-circle" size={18} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <FlatList
        data={showSongList ? songs : []}
        renderItem={renderSongItem}
        keyExtractor={keyExtractor}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          showSongList && !searching && songs.length === 0 ? (
            <Text style={{ color: colors.muted, fontSize: 13, textAlign: "center", marginTop: 28 }}>
              No songs found for &ldquo;{query}&rdquo;.
            </Text>
          ) : undefined
        }
        contentContainerStyle={{ paddingBottom: insets.bottom + (currentSong ? 132 : 68) }}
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
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    height: 44,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 12,
  },
  input: { flex: 1, fontSize: 14.5 },
  filterRow: { flexDirection: "row", gap: 18, marginBottom: 14, paddingTop: 2 },
  filterTabItem: {
    alignItems: "center",
    gap: 5,
    paddingVertical: 2,
  },
  filterCapsule: {
    width: 18,
    height: 3,
    borderRadius: 999,
  },
  pill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  recentHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  subHeading: { fontSize: 11, fontWeight: "700", letterSpacing: 1 },
  recentWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  sectionTitle: { fontSize: 19, fontWeight: "800", letterSpacing: -0.3, marginBottom: 10 },
  artistCircleCard: { width: 88, alignItems: "center" },
  artistCircleImg: { width: 82, height: 82, borderRadius: 41, marginBottom: 6 },
  artistCircleName: { fontSize: 13, fontWeight: "700", textAlign: "center" },
  artistCircleSub: { fontSize: 11, marginTop: 1 },
  artistRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 8,
    paddingHorizontal: 4,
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
  songSub: { fontSize: 12, marginTop: 2 },
  durText: { fontSize: 12, fontVariant: ["tabular-nums"], marginHorizontal: 2 },
  moreBtn: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
  catGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  catCard: {
    width: "48.4%",
    height: 110,
    borderRadius: 14,
    overflow: "hidden",
    padding: 12,
    justifyContent: "flex-end",
  },
  catTitle: { color: "#ffffff", fontSize: 14, fontWeight: "800", zIndex: 2 },
});
