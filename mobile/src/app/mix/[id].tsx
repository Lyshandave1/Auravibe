import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, StyleSheet, Text, View } from "react-native";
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
import { useOffline } from "@/context/offline-context";
import { prewarmTracks, usePlayer } from "@/context/player-context";
import { PlayingBars } from "@/components/playing-bars";
import { MiniPlayer } from "@/components/mini-player";
import { DownloadCircleButton } from "@/components/download-circle-button";
import { Tap as Pressable } from "@/components/tap";
import { FeedData, Song } from "@/types/api";

type MixItem = NonNullable<FeedData["mixes"]>[number];

const ROW_HEIGHT = 62;

interface MixSongRowProps {
  song: Song;
  isCurrent: boolean;
  isPlaying: boolean;
  isDownloaded: boolean;
  isDownloading: boolean;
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
  isDownloaded,
  isDownloading,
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

        {isDownloading ? (
          <Ionicons
            name="cloud-download-outline"
            size={14}
            color={mutedColor}
            style={{ marginRight: 2, opacity: 0.7 }}
          />
        ) : isDownloaded ? (
          <Ionicons
            name="cloud-done"
            size={14}
            color={accentColor}
            style={{ marginRight: 2 }}
          />
        ) : null}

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
  const { showSheet } = useAppSheet();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { currentSong, isPlaying, playSong, togglePlayPause, openActionSheet } = usePlayer();
  const { downloadedIds, downloadingMap, downloadPlaylist, removePlaylistDownloads } = useOffline();

  const [feed, setFeed] = useState<FeedData | null>(() => getMemCache<FeedData>("home_feed"));

  useEffect(() => {
    let cancelled = false;
    readCache<FeedData>("home_feed").then((cached) => {
      if (!cancelled && cached) setFeed(cached);
    });
    api
      .get<FeedData>("/content/feed", { timeout: 8000 })
      .then((res) => {
        if (!cancelled && res.data) {
          setFeed(res.data);
          writeCache("home_feed", res.data);
        }
      })
      .catch(() => {});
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

  const cover = resolveUrl(mix?.cover || songs[0]?.coverUrl, "full");
  const currentSongId = currentSong ? String(currentSong.id) : "";

  const isPlayingThisMix = useMemo(
    () => Boolean(currentSongId && songs.some((s) => String(s.id) === currentSongId)),
    [currentSongId, songs]
  );

  const allDownloaded =
    songs.length > 0 && songs.every((s) => downloadedIds.has(String(s.id)));
  const isDownloadingAny = songs.some((s) => typeof downloadingMap[String(s.id)] === "number");

  const totalDurationLabel = useMemo(() => {
    const totalSec = songs.reduce((acc, s) => acc + (Number(s.duration) || 0), 0);
    if (totalSec <= 0) return "";
    const mins = Math.max(1, Math.round(totalSec / 60));
    if (mins >= 60) {
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      return m > 0 ? `${h} hr ${m} min` : `${h} hr`;
    }
    return `${mins} min`;
  }, [songs]);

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

  const handleDownloadPress = useCallback(() => {
    if (!songs.length) return;
    if (allDownloaded) {
      showSheet({
        title: "Remove Downloads",
        subtitle: `Remove ${songs.length} downloaded ${songs.length === 1 ? "song" : "songs"} from offline storage?`,
        actions: [
          {
            label: "Remove Downloads",
            icon: "trash-outline",
            tone: "destructive",
            onPress: () => {
              void removePlaylistDownloads(songs);
            },
          },
        ],
      });
    } else {
      void downloadPlaylist(songs);
    }
  }, [songs, allDownloaded, showSheet, removePlaylistDownloads, downloadPlaylist]);

  const renderItem = useCallback(
    ({ item }: { item: Song }) => {
      const sid = String(item.id);
      const isCurrent = Boolean(currentSongId && sid === currentSongId);
      return (
        <MixSongRow
          song={item}
          isCurrent={isCurrent}
          isPlaying={isCurrent && isPlaying}
          isDownloaded={downloadedIds.has(sid)}
          isDownloading={typeof downloadingMap[sid] === "number"}
          fgColor={colors.fg}
          mutedColor={colors.muted}
          accentColor={colors.accent}
          surfaceAltColor={colors.surfaceAlt}
          borderColor={colors.border}
          onPress={handleTrackPress}
          onMore={openActionSheet}
        />
      );
    },
    [
      currentSongId,
      isPlaying,
      downloadedIds,
      downloadingMap,
      colors.fg,
      colors.muted,
      colors.accent,
      colors.surfaceAlt,
      colors.border,
      handleTrackPress,
      openActionSheet,
    ]
  );

  const keyExtractor = useCallback((item: Song, idx: number) => `${item.id}-${idx}`, []);

  const glassBtnBg =
    mode === "dark" ? "rgba(255,255,255,0.1)" : "rgba(15,23,42,0.07)";

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusBar style={mode === "dark" ? "light" : "dark"} />
      <FlatList
        data={songs}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        ListHeaderComponent={
          <View style={[styles.heroWrap, { paddingTop: insets.top + 10 }]}>
            {cover ? (
              <Image
                source={{ uri: cover }}
                style={[styles.heroBgBlur, { opacity: mode === "dark" ? 0.36 : 0.22 }]}
                contentFit="cover"
                cachePolicy="memory-disk"
                transition={0}
                blurRadius={55}
              />
            ) : null}
            <LinearGradient
              colors={
                mode === "dark"
                  ? ["rgba(8,8,8,0.18)", "rgba(8,8,8,0.68)", colors.bg]
                  : ["rgba(231,234,239,0.22)", "rgba(231,234,239,0.78)", colors.bg]
              }
              locations={[0, 0.62, 1]}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />

            {/* Minimal Top Bar */}
            <View style={styles.topBar}>
              <Pressable
                onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)"))}
                hitSlop={10}
                activeOpacity={0.55}
                style={[styles.topCircleBtn, { backgroundColor: glassBtnBg }]}
              >
                <Ionicons name="chevron-back" size={20} color={colors.fg} style={{ marginRight: 1 }} />
              </Pressable>
              <Text style={[styles.kicker, { color: colors.accent }]}>MADE FOR YOU</Text>
              <View style={{ width: 38 }} />
            </View>

            {/* Centered Big Cover Art */}
            <View style={styles.heroCenter}>
              <View
                style={[
                  styles.coverShadow,
                  { shadowColor: "#000", elevation: mode === "dark" ? 14 : 8 },
                ]}
              >
                {cover ? (
                  <Image
                    source={{ uri: cover }}
                    style={[styles.cover, { backgroundColor: colors.surfaceAlt }]}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    priority="high"
                    transition={0}
                  />
                ) : (
                  <View style={[styles.cover, { backgroundColor: colors.surfaceAlt }]} />
                )}
              </View>

              <Text numberOfLines={2} style={[styles.title, { color: colors.fg }]}>
                {mix?.title || "Daily Mix"}
              </Text>

              {mix?.description ? (
                <Text numberOfLines={2} style={[styles.desc, { color: colors.muted }]}>
                  {mix.description}
                </Text>
              ) : null}

              <Text style={[styles.meta, { color: colors.muted }]}>
                {songs.length} {songs.length === 1 ? "song" : "songs"}
                {totalDurationLabel ? ` · ${totalDurationLabel}` : ""}
              </Text>
            </View>

            {/* Centered Symmetric 3-Icon Controls: Download · Play (Dead-Center) · Shuffle */}
            {songs.length > 0 && (
              <View style={styles.controlsRow}>
                <DownloadCircleButton
                  allDownloaded={allDownloaded}
                  isDownloading={isDownloadingAny}
                  disabled={songs.length === 0}
                  accentColor={colors.accent}
                  fgColor={colors.fg}
                  surfaceColor={colors.surface}
                  borderColor={colors.border}
                  onPress={handleDownloadPress}
                />

                <Pressable
                  onPress={handlePlayAll}
                  hitSlop={8}
                  activeOpacity={0.78}
                  style={[styles.playCircleBtn, { backgroundColor: colors.accent }]}
                >
                  <Ionicons
                    name={isPlayingThisMix && isPlaying ? "pause" : "play"}
                    size={26}
                    color="#ffffff"
                    style={!(isPlayingThisMix && isPlaying) ? { marginLeft: 3 } : undefined}
                  />
                </Pressable>

                <Pressable
                  onPress={handleShuffle}
                  hitSlop={10}
                  activeOpacity={0.6}
                  style={[
                    styles.secondaryCircleBtn,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  <Ionicons name="shuffle" size={20} color={colors.fg} />
                </Pressable>
              </View>
            )}
          </View>
        }
        ListEmptyComponent={
          <Text style={{ color: colors.muted, fontSize: 13, textAlign: "center", marginTop: 32 }}>
            No songs in this mix yet.
          </Text>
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
  heroWrap: {
    position: "relative",
    overflow: "hidden",
    paddingBottom: 22,
  },
  heroBgBlur: {
    position: "absolute",
    top: -40,
    left: -40,
    right: -40,
    height: 360,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    marginBottom: 14,
  },
  topCircleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  kicker: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.4,
  },
  heroCenter: {
    alignItems: "center",
    paddingHorizontal: 28,
  },
  coverShadow: {
    borderRadius: 18,
    shadowOpacity: 0.36,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    marginBottom: 16,
  },
  cover: {
    width: 196,
    height: 196,
    borderRadius: 18,
  },
  title: {
    fontSize: 23,
    fontWeight: "800",
    letterSpacing: -0.4,
    textAlign: "center",
  },
  desc: {
    fontSize: 13,
    textAlign: "center",
    marginTop: 5,
    lineHeight: 18,
  },
  meta: {
    fontSize: 12,
    fontWeight: "600",
    marginTop: 6,
    fontVariant: ["tabular-nums"],
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 20,
    marginTop: 18,
  },
  playCircleBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.28,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  secondaryCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  songRow: {
    height: ROW_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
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
