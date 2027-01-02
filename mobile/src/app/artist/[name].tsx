import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  LayoutAnimation,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { api, formatDuration, resolveUrl } from "@/lib/api";
import { getMemCache, readCache, writeCache } from "@/lib/cache";
import { prefetchImages } from "@/lib/image-prefetch";
import { useAppTheme } from "@/context/theme-context";
import { useAppSheet } from "@/context/sheet-context";
import { prewarmTracks, usePlayer } from "@/context/player-context";
import { useData } from "@/context/data-context";
import { useAuth } from "@/context/auth-context";
import { PlayingBars } from "@/components/playing-bars";
import { MiniPlayer } from "@/components/mini-player";
import { Tap as Pressable } from "@/components/tap";
import { Song } from "@/types/api";

interface ArtistPayload {
  name: string;
  image?: string;
  imageUrl?: string;
  picture?: string;
  listeners?: string;
  monthlyListeners?: number;
  songs?: Song[];
  topTracks?: Song[];
}

const ROW_HEIGHT = 62;

const DUMMY_TRACK_RE =
  /\b(karaoke|ringtone|8d audio|slowed\s*\+?\s*reverb|sped up|nightcore|tribute to|made famous by|originally performed by|backing track|instrumental cover|cover version)\b/i;

function isCleanTrack(song: Song): boolean {
  if (!song || !song.title || !song.title.trim()) return false;
  if (DUMMY_TRACK_RE.test(song.title)) return false;
  if (song.album && DUMMY_TRACK_RE.test(song.album)) return false;
  if (typeof song.duration === "number" && song.duration > 0 && song.duration < 30) {
    return false;
  }
  return true;
}

interface ArtistAlbumGroup {
  title: string;
  coverUrl?: string;
  tracks: Song[];
}

interface ArtistTrackRowProps {
  song: Song;
  index: number;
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

const ArtistTrackRow = React.memo(function ArtistTrackRow({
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
}: ArtistTrackRowProps) {
  const cover = resolveUrl(song.coverUrl);
  return (
    <View>
      <Pressable onPress={() => onPress(song, isCurrent)} style={styles.songRow}>
        <View style={styles.artWrap}>
          {cover ? (
            <Image
              source={{ uri: cover }}
              style={[styles.art, { backgroundColor: surfaceAltColor }]}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={0}
            />
          ) : (
            <View
              style={[
                styles.art,
                { backgroundColor: surfaceAltColor, alignItems: "center", justifyContent: "center" },
              ]}
            >
              <Ionicons name="musical-notes" size={18} color={mutedColor} />
            </View>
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
              { color: isCurrent ? accentColor : fgColor },
            ]}
          >
            {song.title}
          </Text>
          <Text numberOfLines={1} style={[styles.songSub, { color: mutedColor }]}>
            {song.album || song.artist}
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
          style={styles.actionIconBtn}
        >
          <Ionicons name="ellipsis-horizontal" size={18} color={mutedColor} />
        </Pressable>
      </Pressable>
      <View style={[styles.rowDivider, { backgroundColor: borderColor }]} />
    </View>
  );
});

export default function ArtistScreen() {
  const { name, image: routeImage } = useLocalSearchParams<{ name: string; image?: string }>();
  const artistName = decodeURIComponent(name || "");
  const initialRouteImg = useMemo(() => {
    if (!routeImage) return "";
    try {
      return decodeURIComponent(routeImage);
    } catch {
      return routeImage;
    }
  }, [routeImage]);
  const { colors, mode } = useAppTheme();
  const { showSheet } = useAppSheet();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, signInWithGoogle } = useAuth();
  const {
    currentSong,
    isPlaying,
    playSong,
    togglePlayPause,
    openActionSheet,
  } = usePlayer();
  const { followedArtists, followedArtistKeys, toggleFollowArtist } = useData();

  const cacheKey = `artist_${artistName.toLowerCase()}`;
  const artistSeed = useMemo(() => {
    if (!artistName) return null;
    const target = artistName.toLowerCase().trim();
    const cachedTop = getMemCache<Array<{ name?: string; image?: string; imageUrl?: string; picture?: string; fans?: number; monthlyListeners?: number }>>("top_artists");
    const topHit = Array.isArray(cachedTop)
      ? cachedTop.find((a) => (a.name || "").toLowerCase().trim() === target)
      : undefined;
    const followedHit = followedArtists.find(
      (a) => (a.name || "").toLowerCase().trim() === target
    );
    const seedImg =
      initialRouteImg ||
      followedHit?.coverUrl ||
      topHit?.image ||
      topHit?.imageUrl ||
      topHit?.picture ||
      "";
    const seedListeners = topHit?.monthlyListeners || topHit?.fans;
    if (!seedImg && !seedListeners) return null;
    return {
      name: topHit?.name || followedHit?.name || artistName,
      image: seedImg || undefined,
      monthlyListeners: seedListeners,
    };
  }, [artistName, followedArtists, initialRouteImg]);

  const [data, setData] = useState<ArtistPayload | null>(() => {
    const mem = getMemCache<ArtistPayload>(cacheKey);
    if (mem) return mem;
    return artistSeed;
  });
  const [loading, setLoading] = useState(() => {
    const mem = getMemCache<ArtistPayload>(cacheKey);
    return !(mem && ((mem.songs && mem.songs.length > 0) || (mem.topTracks && mem.topTracks.length > 0)));
  });
  const [showFilter, setShowFilter] = useState(false);
  const [filterText, setFilterText] = useState("");
  const filterInputRef = useRef<any>(null);

  const toggleSearchBar = useCallback(() => {
    setShowFilter((prev) => {
      const next = !prev;
      LayoutAnimation.configureNext({
        duration: 140,
        create: {
          type: LayoutAnimation.Types.easeInEaseOut,
          property: LayoutAnimation.Properties.opacity,
        },
        update: {
          type: LayoutAnimation.Types.easeInEaseOut,
        },
        delete: {
          type: LayoutAnimation.Types.easeInEaseOut,
          property: LayoutAnimation.Properties.opacity,
        },
      });
      if (!next) {
        setFilterText("");
        Keyboard.dismiss();
      } else {
        requestAnimationFrame(() => filterInputRef.current?.focus());
      }
      return next;
    });
  }, []);

  const normKey = (data?.name || artistName)
    .toLowerCase()
    .trim()
    .replace(/[-_.'’`\s]/g, "");
  const following = followedArtistKeys.has(normKey);

  useEffect(() => {
    if (!artistName) return;
    let cancelled = false;

    // Immediately sync RAM cache or artistSeed (route image / followedArtists / top_artists)
    const mem = getMemCache<ArtistPayload>(cacheKey);
    if (mem) {
      setData(mem);
      if ((mem.songs && mem.songs.length > 0) || (mem.topTracks && mem.topTracks.length > 0)) {
        setLoading(false);
      }
    } else if (artistSeed) {
      setData(artistSeed);
    }

    readCache<ArtistPayload>(cacheKey).then((cached) => {
      if (!cancelled && cached) {
        setData(cached);
        setLoading(false);
        const list = cached.songs || cached.topTracks || [];
        prefetchImages([cached.image || cached.imageUrl || cached.picture, ...list.slice(0, 12).map((s) => s.coverUrl)], 14);
      }
    });

    api
      .get<ArtistPayload>(`/music/artist/${encodeURIComponent(artistName)}`)
      .then((res) => {
        if (!cancelled && res.data) {
          setData(res.data);
          writeCache(cacheKey, res.data);
          const list = res.data.songs || res.data.topTracks || [];
          prefetchImages([res.data.image || res.data.imageUrl || res.data.picture, ...list.slice(0, 12).map((s) => s.coverUrl)], 14);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [artistName, cacheKey, artistSeed]);

  const tracks = useMemo(() => {
    const raw = data?.songs || data?.topTracks || [];
    const seenIds = new Set<string>();
    const seenTitles = new Set<string>();
    const clean: Song[] = [];
    for (const s of raw) {
      if (!isCleanTrack(s)) continue;
      const idKey = String(s.id);
      const normTitle = s.title
        .toLowerCase()
        .replace(/\s*[\(\[].*?[\)\]]/g, "")
        .replace(/[^a-z0-9]/g, "");
      if (seenIds.has(idKey) || (normTitle && seenTitles.has(normTitle))) continue;
      seenIds.add(idKey);
      if (normTitle) seenTitles.add(normTitle);
      clean.push(s);
    }
    return clean;
  }, [data]);
  const tracksRef = useRef<Song[]>(tracks);
  tracksRef.current = tracks;

  const artistAlbums = useMemo<ArtistAlbumGroup[]>(() => {
    const map = new Map<string, ArtistAlbumGroup>();
    for (const s of tracks) {
      const albTitle = (s.album || "").trim();
      if (!albTitle) continue;
      const key = albTitle.toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.tracks.push(s);
        if (!existing.coverUrl && s.coverUrl) existing.coverUrl = s.coverUrl;
      } else {
        map.set(key, {
          title: albTitle,
          coverUrl: s.coverUrl,
          tracks: [s],
        });
      }
    }
    return Array.from(map.values()).slice(0, 12);
  }, [tracks]);

  // Pre-warm top 8 visible tracks in backend RAM so tapping ANY song starts instantaneously!
  useEffect(() => {
    if (tracks.length > 0) {
      prewarmTracks(tracks, 8);
    }
  }, [tracks]);

  const filteredTracks = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return tracks;
    return tracks.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        (s.album || "").toLowerCase().includes(q)
    );
  }, [tracks, filterText]);

  const heroImg = resolveUrl(
    data?.image || data?.imageUrl || data?.picture || tracks[0]?.coverUrl,
    "full"
  );

  const currentSongId = currentSong ? String(currentSong.id) : "";

  const isPlayingThisArtist = useMemo(
    () => Boolean(currentSongId && tracks.some((t) => String(t.id) === currentSongId)),
    [currentSongId, tracks]
  );

  const handleTrackPress = useCallback(
    (song: Song, isCurrent: boolean) => {
      if (isCurrent) togglePlayPause();
      else playSong(song, tracksRef.current);
    },
    [playSong, togglePlayPause]
  );

  const handlePlayAll = useCallback(() => {
    if (!tracks.length) return;
    if (isPlayingThisArtist) togglePlayPause();
    else playSong(tracks[0], tracks);
  }, [tracks, isPlayingThisArtist, togglePlayPause, playSong]);

  const handleShuffle = useCallback(() => {
    if (!tracks.length) return;
    const shuffled = [...tracks];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    playSong(shuffled[0], shuffled);
  }, [tracks, playSong]);

  const handleFollow = useCallback(() => {
    const targetName = data?.name || artistName;
    if (!user) {
      showSheet({
        title: "Sign in required",
        subtitle: `Sign in to follow ${targetName} and sync across your devices.`,
        actions: [
          {
            label: "Continue with Google",
            icon: "logo-google",
            tone: "accent",
            onPress: async () => {
              const res = await signInWithGoogle();
              if (res.ok) toggleFollowArtist(targetName, heroImg);
            },
          },
        ],
      });
      return;
    }
    toggleFollowArtist(targetName, heroImg);
  }, [data?.name, artistName, user, showSheet, signInWithGoogle, toggleFollowArtist, heroImg]);

  const handleArtistMore = useCallback(() => {
    const targetName = data?.name || artistName;
    showSheet({
      title: targetName,
      subtitle: "Artist options",
      actions: [
        {
          label: following ? "Unfollow Artist" : "Follow Artist",
          icon: following ? "person-remove-outline" : "person-add-outline",
          tone: following ? "destructive" : "accent",
          onPress: handleFollow,
        },
        {
          label: "Shuffle Play",
          icon: "shuffle",
          onPress: handleShuffle,
        },
        {
          label: "Share Artist",
          icon: "share-social-outline",
          onPress: () => {
            Share.share({
              message: `Listen to ${targetName} on Auravibe: https://auravibe-app.vercel.app/artist/${encodeURIComponent(targetName)}`,
            }).catch(() => {});
          },
        },
      ],
    });
  }, [data?.name, artistName, showSheet, following, handleFollow, handleShuffle]);

  const renderItem = useCallback(
    ({ item, index }: { item: Song; index: number }) => {
      const isCurrent = Boolean(currentSongId && String(item.id) === currentSongId);
      return (
        <View style={{ paddingHorizontal: 16 }}>
          <ArtistTrackRow
            song={item}
            index={index}
            isCurrent={isCurrent}
            isPlaying={isCurrent && isPlaying}
            fgColor={colors.fg}
            mutedColor={colors.muted}
            accentColor={colors.accent}
            surfaceAltColor={colors.surfaceAlt}
            borderColor={colors.border}
            onPress={handleTrackPress}
            onMore={openActionSheet}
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
      colors.border,
      handleTrackPress,
      openActionSheet,
    ]
  );

  const keyExtractor = useCallback((item: Song) => String(item.id), []);

  const listFooter = useMemo(() => {
    if (loading || filterText.trim() || artistAlbums.length === 0) return undefined;
    return (
      <View style={styles.albumsSection}>
        <Text style={[styles.sectionTitle, { color: colors.fg, paddingHorizontal: 16 }]}>
          Albums &amp; Singles
        </Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.albumsList}
        >
          {artistAlbums.map((alb) => {
            const cover = resolveUrl(alb.coverUrl);
            return (
              <Pressable
                key={alb.title}
                onPress={() => playSong(alb.tracks[0], alb.tracks)}
                style={styles.albumCard}
              >
                {cover ? (
                  <Image
                    source={{ uri: cover }}
                    style={[styles.albumImg, { backgroundColor: colors.surfaceAlt }]}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    transition={0}
                  />
                ) : (
                  <View style={[styles.albumImg, { backgroundColor: colors.surfaceAlt }]} />
                )}
                <Text numberOfLines={1} style={[styles.albumTitle, { color: colors.fg }]}>
                  {alb.title}
                </Text>
                <Text numberOfLines={1} style={[styles.albumSub, { color: colors.muted }]}>
                  {alb.tracks.length === 1 ? "Single" : `${alb.tracks.length} tracks`}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    );
  }, [loading, filterText, artistAlbums, colors.fg, colors.muted, colors.surfaceAlt, playSong]);

  const listHeader = (
    <View>
      {/* Edge-to-Edge Curved Cinematic Hero Banner (Consistent in Dark & Light Mode) */}
      <View
        style={[
          styles.hero,
          styles.heroCard,
          { paddingTop: insets.top + 12 },
          mode === "dark" && {
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderColor: "rgba(255,255,255,0.12)",
          },
        ]}
      >
        {heroImg ? (
          <Image
            source={{ uri: heroImg }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            contentPosition="top"
            cachePolicy="memory-disk"
            priority="high"
            transition={0}
          />
        ) : null}
        <LinearGradient
          colors={["rgba(0,0,0,0.34)", "rgba(0,0,0,0.28)", "rgba(8,8,8,0.86)"]}
          locations={[0, 0.48, 1]}
          style={StyleSheet.absoluteFill}
        />

        <View style={styles.heroTop}>
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)"))}
            style={styles.circleTopBtn}
            hitSlop={12}
          >
            <Ionicons name="chevron-back" size={22} color="#ffffff" />
          </Pressable>
          <Pressable
            onPress={toggleSearchBar}
            style={styles.circleTopBtn}
            hitSlop={12}
          >
            <Ionicons name={showFilter ? "close" : "search"} size={18} color="#ffffff" />
          </Pressable>
        </View>

        <View style={{ marginTop: 94 }}>
          <View style={styles.verifiedRow}>
            <Ionicons name="checkmark-circle" size={16} color="#38bdf8" />
            <Text style={styles.verifiedText}>Verified Artist</Text>
          </View>
          <Text numberOfLines={2} style={styles.artistTitle}>
            {data?.name || artistName}
          </Text>
          {data?.monthlyListeners && Number(data.monthlyListeners) > 0 ? (
            <Text style={styles.listeners}>
              {`${Number(data.monthlyListeners).toLocaleString()} fans`}
            </Text>
          ) : data?.listeners ? (
            <Text style={styles.listeners}>{data.listeners}</Text>
          ) : null}
        </View>
      </View>

      <View style={{ paddingHorizontal: 16, paddingTop: 14 }}>
        {/* Instant Native-Animated Song Filter Bar */}
        {showFilter && (
          <View
            style={[
              styles.filterWrap,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Ionicons name="search" size={16} color={colors.muted} />
            <TextInput
              ref={filterInputRef}
              value={filterText}
              onChangeText={setFilterText}
              placeholder={`Filter ${data?.name || artistName}'s songs...`}
              placeholderTextColor={colors.muted}
              autoFocus
              returnKeyType="search"
              onSubmitEditing={() => Keyboard.dismiss()}
              style={[styles.filterInput, { color: colors.fg }]}
            />
            {filterText.length > 0 && (
              <Pressable onPress={() => setFilterText("")} hitSlop={8}>
                <Ionicons name="close-circle" size={16} color={colors.muted} />
              </Pressable>
            )}
          </View>
        )}

        {/* Controls Row: Play Circle + Shuffle Circle + FOLLOW Pill + ⋯ */}
        <View style={styles.controlsRow}>
          <Pressable
            onPress={handlePlayAll}
            style={[styles.playCircle, { backgroundColor: colors.accent }]}
          >
            <Ionicons
              name={isPlayingThisArtist && isPlaying ? "pause" : "play"}
              size={24}
              color="#ffffff"
              style={!(isPlayingThisArtist && isPlaying) ? { marginLeft: 3 } : undefined}
            />
          </Pressable>

          <Pressable
            onPress={handleShuffle}
            style={[
              styles.iconCircle,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Ionicons name="shuffle" size={18} color={colors.fg} />
          </Pressable>

          <Pressable
            onPress={handleFollow}
            hitSlop={8}
            activeOpacity={0.6}
            style={[
              styles.followPill,
              {
                backgroundColor: following ? colors.surface : "transparent",
                borderColor: following
                  ? colors.border
                  : mode === "dark"
                    ? "rgba(255,255,255,0.28)"
                    : "rgba(15,23,42,0.24)",
              },
            ]}
          >
            {following && (
              <Ionicons name="checkmark" size={15} color={colors.accent} />
            )}
            <Text style={[styles.followText, { color: colors.fg }]}>
              {following ? "Following" : "Follow"}
            </Text>
          </Pressable>

          <Pressable
            onPress={handleArtistMore}
            style={[
              styles.iconCircle,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Ionicons name="ellipsis-horizontal" size={18} color={colors.muted} />
          </Pressable>
        </View>

        <Text style={[styles.sectionTitle, { color: colors.fg }]}>Popular</Text>
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusBar style="light" />
      <FlatList
        data={loading ? [] : filteredTracks}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        ListHeaderComponent={listHeader}
        ListFooterComponent={listFooter}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator size="small" color={colors.accent} style={{ marginTop: 28 }} />
          ) : (
            <Text
              style={{ color: colors.muted, fontSize: 13, textAlign: "center", marginTop: 20 }}
            >
              No tracks found.
            </Text>
          )
        }
        contentContainerStyle={{ paddingBottom: insets.bottom + (currentSong ? 84 : 24) }}
        showsVerticalScrollIndicator={false}
        overScrollMode="never"
        keyboardShouldPersistTaps="handled"
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        windowSize={7}
        removeClippedSubviews
      />

      {/* Docked Mini Player on Artist Screen (opaque bottom shield — zero track peek-through) */}
      <MiniPlayer docked />
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    paddingHorizontal: 16,
    paddingBottom: 22,
    justifyContent: "space-between",
    overflow: "hidden",
  },
  heroCard: {
    backgroundColor: "#111111",
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    elevation: 6,
    shadowColor: "#000",
    shadowOpacity: 0.22,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  heroTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  circleTopBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  verifiedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginBottom: 4,
  },
  verifiedText: { color: "rgba(255,255,255,0.92)", fontSize: 12, fontWeight: "600" },
  artistTitle: {
    color: "#ffffff",
    fontSize: 34,
    fontWeight: "800",
    letterSpacing: -0.6,
    textShadowColor: "rgba(0,0,0,0.5)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  listeners: {
    color: "rgba(255,255,255,0.9)",
    fontSize: 13,
    marginTop: 4,
    fontVariant: ["tabular-nums"],
    textShadowColor: "rgba(0,0,0,0.45)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  filterWrap: {
    height: 40,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
  },
  filterInput: {
    flex: 1,
    fontSize: 13,
    paddingVertical: 0,
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 20,
    marginTop: 4,
  },
  playCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
    elevation: 6,
    shadowColor: "#8467F2",
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  followPill: {
    height: 38,
    paddingHorizontal: 18,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  followText: {
    fontSize: 13,
    fontWeight: "700",
  },
  sectionTitle: { fontSize: 18, fontWeight: "800", marginBottom: 10 },
  songRow: {
    height: ROW_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 8,
    borderRadius: 12,
  },
  rankWrap: {
    width: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  rank: {
    textAlign: "center",
    fontSize: 12,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  artWrap: {
    position: "relative",
    width: 46,
    height: 46,
    borderRadius: 9,
    overflow: "hidden",
  },
  art: { width: 46, height: 46, borderRadius: 9 },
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
  actionIconBtn: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  albumsSection: { marginTop: 24, marginBottom: 8 },
  albumsList: { paddingHorizontal: 16, gap: 14 },
  albumCard: { width: 132 },
  albumImg: { width: 132, height: 132, borderRadius: 12, marginBottom: 8 },
  albumTitle: { fontSize: 13, fontWeight: "700" },
  albumSub: { fontSize: 11, marginTop: 2 },
});
