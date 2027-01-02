import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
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
import { prewarmTracks, usePlayer } from "@/context/player-context";
import { PlayingBars } from "@/components/playing-bars";
import { MiniPlayer } from "@/components/mini-player";
import { Tap as Pressable } from "@/components/tap";
import { FeedData, Song } from "@/types/api";

type MixItem = NonNullable<FeedData["mixes"]>[number];

const ROW_HEIGHT = 62;

interface MixSongRowProps {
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

const MixSongRow = React.memo(function MixSongRow({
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
}: MixSongRowProps) {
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
            <View style={[styles.art, { backgroundColor: surfaceAltColor }]} />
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

export default function MixDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors, mode } = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { currentSong, isPlaying, playSong, togglePlayPause, openActionSheet } = usePlayer();

  const [feed, setFeed] = useState<FeedData | null>(() => getMemCache<FeedData>("home_feed"));
  const [loading, setLoading] = useState(() => !getMemCache<FeedData>("home_feed"));

  useEffect(() => {
    let cancelled = false;
    readCache<FeedData>("home_feed").then((cached) => {
      if (!cancelled && cached) {
        setFeed(cached);
        setLoading(false);
      }
    });
    api
      .get<FeedData>("/content/feed", { timeout: 8000 })
      .then((res) => {
        if (!cancelled && res.data) {
          setFeed(res.data);
          writeCache("home_feed", res.data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const mix: MixItem | undefined = useMemo(
    () => (feed?.mixes || []).find((m) => String(m.id) === String(id)),
    [feed, id]
  );

  const songs: Song[] = useMemo(() => mix?.songs || [], [mix]);
  const songsRef = useRef<Song[]>(songs);
  songsRef.current = songs;

  useEffect(() => {
    if (songs.length > 0) prewarmTracks(songs, 8);
  }, [songs]);

  const cover = resolveUrl(mix?.cover || songs[0]?.coverUrl);
  const currentSongId = currentSong ? String(currentSong.id) : "";

  const isPlayingThisMix = useMemo(
    () => Boolean(currentSongId && songs.some((s) => String(s.id) === currentSongId)),
    [currentSongId, songs]
  );

  const handleTrackPress = useCallback(
    (song: Song, isCurrent: boolean) => {
      if (isCurrent) togglePlayPause();
      else playSong(song, songsRef.current);
    },
    [playSong, togglePlayPause]
  );

  const handlePlayAll = useCallback(() => {
    if (!songs.length) return;
    if (isPlayingThisMix) togglePlayPause();
    else playSong(songs[0], songs);
  }, [songs, isPlayingThisMix, togglePlayPause, playSong]);

  const handleShuffle = useCallback(() => {
    if (!songs.length) return;
    const shuffled = [...songs];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    playSong(shuffled[0], shuffled);
  }, [songs, playSong]);

  const renderItem = useCallback(
    ({ item, index }: { item: Song; index: number }) => {
      const isCurrent = Boolean(currentSongId && String(item.id) === currentSongId);
      return (
        <View style={{ paddingHorizontal: 16 }}>
          <MixSongRow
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
      handleTrackPress,
      openActionSheet,
    ]
  );

  const keyExtractor = useCallback((item: Song, idx: number) => `${item.id}-${idx}`, []);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusBar style="light" />
      <FlatList
        data={loading ? [] : songs}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        ListHeaderComponent={
          <View>
            {/* Curved Cinematic Mix Hero Header */}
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
              {cover ? (
                <Image
                  source={{ uri: cover }}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                  transition={0}
                  blurRadius={22}
                />
              ) : null}
              <LinearGradient
                colors={["rgba(0,0,0,0.36)", "rgba(0,0,0,0.48)", "rgba(8,8,8,0.90)"]}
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
                <View style={styles.mixTag}>
                  <Text style={styles.mixTagText}>MADE FOR YOU</Text>
                </View>
                <View style={{ width: 36 }} />
              </View>

              <View style={styles.heroRow}>
                {cover ? (
                  <Image
                    source={{ uri: cover }}
                    style={[styles.heroCover, { backgroundColor: "#161616" }]}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    priority="high"
                    transition={0}
                  />
                ) : (
                  <View style={[styles.heroCover, { backgroundColor: "#161616" }]} />
                )}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={2} style={styles.mixTitle}>
                    {mix?.title || "Daily Mix"}
                  </Text>
                  {mix?.description ? (
                    <Text numberOfLines={2} style={styles.mixDesc}>
                      {mix.description}
                    </Text>
                  ) : null}
                  <Text style={styles.mixCount}>{songs.length} songs</Text>
                </View>
              </View>
            </View>

            {/* Controls Row */}
            <View style={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10 }}>
              {songs.length > 0 && (
                <View style={styles.controlsRow}>
                  <Pressable
                    onPress={handlePlayAll}
                    style={[styles.playCircle, { backgroundColor: colors.accent }]}
                  >
                    <Ionicons
                      name={isPlayingThisMix && isPlaying ? "pause" : "play"}
                      size={24}
                      color="#ffffff"
                      style={!(isPlayingThisMix && isPlaying) ? { marginLeft: 3 } : undefined}
                    />
                  </Pressable>

                  <Pressable
                    onPress={handleShuffle}
                    style={[
                      styles.shufflePill,
                      { backgroundColor: colors.surface, borderColor: colors.border },
                    ]}
                  >
                    <Ionicons name="shuffle" size={16} color={colors.fg} />
                    <Text style={{ color: colors.fg, fontSize: 13, fontWeight: "700" }}>
                      Shuffle
                    </Text>
                  </Pressable>
                </View>
              )}

              <Text style={[styles.sectionTitle, { color: colors.fg }]}>Tracks</Text>
            </View>
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator size="small" color={colors.accent} style={{ marginTop: 40 }} />
          ) : (
            <Text style={{ color: colors.muted, fontSize: 13, textAlign: "center", marginTop: 32 }}>
              No songs in this mix yet.
            </Text>
          )
        }
        contentContainerStyle={{ paddingBottom: insets.bottom + (currentSong ? 84 : 24) }}
        showsVerticalScrollIndicator={false}
        overScrollMode="never"
        keyboardShouldPersistTaps="handled"
        initialNumToRender={14}
        maxToRenderPerBatch={10}
        windowSize={7}
        removeClippedSubviews
      />

      <MiniPlayer docked />
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    paddingHorizontal: 16,
    paddingBottom: 22,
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
  heroTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 18,
  },
  circleTopBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  mixTag: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  mixTagText: {
    color: "#ffffff",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.2,
  },
  heroRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  heroCover: {
    width: 104,
    height: 104,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  mixTitle: {
    color: "#ffffff",
    fontSize: 22,
    fontWeight: "800",
    lineHeight: 26,
  },
  mixDesc: {
    color: "rgba(255,255,255,0.8)",
    fontSize: 12,
    marginTop: 4,
    lineHeight: 17,
  },
  mixCount: {
    color: "#fda4af",
    fontSize: 12,
    fontWeight: "700",
    marginTop: 6,
    fontVariant: ["tabular-nums"],
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 16,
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
  shufflePill: {
    height: 40,
    paddingHorizontal: 18,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  sectionTitle: { fontSize: 18, fontWeight: "800" },
  songRow: {
    height: ROW_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 8,
    borderRadius: 12,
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
  moreBtn: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
});
