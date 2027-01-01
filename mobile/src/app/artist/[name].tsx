import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  LayoutAnimation,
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

interface ArtistTrackRowProps {
  song: Song;
  index: number;
  isCurrent: boolean;
  isPlaying: boolean;
  fgColor: string;
  mutedColor: string;
  accentColor: string;
  surfaceAltColor: string;
  onPress: (song: Song, isCurrent: boolean) => void;
  onMore: (song: Song) => void;
}

const ArtistTrackRow = React.memo(function ArtistTrackRow({
  song,
  index,
  isCurrent,
  isPlaying,
  fgColor,
  mutedColor,
  accentColor,
  surfaceAltColor,
  onPress,
  onMore,
}: ArtistTrackRowProps) {
  const cover = resolveUrl(song.coverUrl);
  return (
    <Pressable
      onPress={() => onPress(song, isCurrent)}
      style={[
        styles.songRow,
        isCurrent && { backgroundColor: surfaceAltColor },
      ]}
    >
      <View style={styles.rankWrap}>
        {isCurrent ? (
          <PlayingBars playing={isPlaying} color={accentColor} />
        ) : (
          <Text numberOfLines={1} style={[styles.rank, { color: mutedColor }]}>
            {index + 1}
          </Text>
        )}
      </View>

      {cover ? (
        <Image source={{ uri: cover }} style={styles.art} contentFit="cover" />
      ) : (
        <View style={[styles.art, { backgroundColor: surfaceAltColor }]} />
      )}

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
  );
});

export default function ArtistScreen() {
  const { name } = useLocalSearchParams<{ name: string }>();
  const artistName = decodeURIComponent(name || "");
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
  const { followedArtistKeys, toggleFollowArtist } = useData();

  const cacheKey = `artist_${artistName.toLowerCase()}`;
  const [data, setData] = useState<ArtistPayload | null>(() =>
    getMemCache<ArtistPayload>(cacheKey)
  );
  const [loading, setLoading] = useState(() => !getMemCache<ArtistPayload>(cacheKey));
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

    readCache<ArtistPayload>(cacheKey).then((cached) => {
      if (!cancelled && cached) {
        setData(cached);
        setLoading(false);
      }
    });

    api
      .get<ArtistPayload>(`/music/artist/${encodeURIComponent(artistName)}`)
      .then((res) => {
        if (!cancelled && res.data) {
          setData(res.data);
          writeCache(cacheKey, res.data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [artistName, cacheKey]);

  const tracks = useMemo(() => data?.songs || data?.topTracks || [], [data]);
  const tracksRef = useRef<Song[]>(tracks);
  tracksRef.current = tracks;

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
    data?.image || data?.imageUrl || data?.picture || tracks[0]?.coverUrl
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
          {
            label: "Go to Profile",
            icon: "person-outline",
            onPress: () => router.push("/(tabs)/profile"),
          },
        ],
      });
      return;
    }
    toggleFollowArtist(targetName, heroImg);
  }, [data?.name, artistName, user, showSheet, signInWithGoogle, toggleFollowArtist, heroImg, router]);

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
      handleTrackPress,
      openActionSheet,
    ]
  );

  const keyExtractor = useCallback(
    (item: Song, index: number) => `${item.id}-${index}`,
    []
  );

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
          />
        ) : null}
        <LinearGradient
          colors={["rgba(0,0,0,0.34)", "rgba(0,0,0,0.28)", "rgba(11,12,16,0.82)"]}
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
            style={[
              styles.followPill,
              {
                backgroundColor: following ? colors.accent : colors.surface,
                borderColor: following
                  ? colors.accent
                  : mode === "dark"
                    ? "rgba(255,255,255,0.28)"
                    : "rgba(15,23,42,0.24)",
              },
            ]}
          >
            <Text
              style={[
                styles.followText,
                { color: following ? "#ffffff" : colors.fg },
              ]}
            >
              {following ? "FOLLOWING" : "FOLLOW"}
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
        contentContainerStyle={{ paddingBottom: 130 }}
        showsVerticalScrollIndicator={false}
        overScrollMode="never"
        keyboardShouldPersistTaps="handled"
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        windowSize={7}
        removeClippedSubviews
      />

      {/* Floating Mini Player on Artist Screen */}
      <View
        pointerEvents="box-none"
        style={{
          position: "absolute",
          left: 14,
          right: 14,
          bottom: Math.max(14, insets.bottom + 8),
        }}
      >
        <MiniPlayer inline />
      </View>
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
    backgroundColor: "#14161e",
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
    shadowColor: "#f43f5e",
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
    alignItems: "center",
    justifyContent: "center",
  },
  followText: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1,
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
  art: { width: 44, height: 44, borderRadius: 8 },
  songTitle: { fontSize: 14, fontWeight: "700" },
  songSub: { fontSize: 12, marginTop: 2 },
  durText: { fontSize: 12, fontVariant: ["tabular-nums"], marginHorizontal: 2 },
  actionIconBtn: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
});
