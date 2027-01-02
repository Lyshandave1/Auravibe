import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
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

const SECTION_META: Record<string, { title: string; key: keyof FeedData }> = {
  popular: { title: "Popular Right Now", key: "popular" },
  recommended: { title: "Recommended", key: "recommended" },
  fresh: { title: "Fresh Finds", key: "new_releases" },
};

const ROW_HEIGHT = 62;

interface SectionRowProps {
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

const SectionSongRow = React.memo(function SectionSongRow({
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
}: SectionRowProps) {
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

export default function SectionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const meta = SECTION_META[String(id || "popular")] || SECTION_META.popular;
  const { colors } = useAppTheme();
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

  const songs: Song[] = useMemo(() => {
    const raw = feed?.[meta.key];
    return Array.isArray(raw) ? (raw as Song[]) : [];
  }, [feed, meta.key]);

  const songsRef = useRef<Song[]>(songs);
  songsRef.current = songs;

  useEffect(() => {
    if (songs.length > 0) prewarmTracks(songs, 8);
  }, [songs]);

  const currentSongId = currentSong ? String(currentSong.id) : "";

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
        <SectionSongRow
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

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        data={songs}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        ListHeaderComponent={
          <View style={{ paddingTop: insets.top + 10, paddingHorizontal: 16, paddingBottom: 14 }}>
            <View style={styles.header}>
              <Pressable
                onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)"))}
                hitSlop={10}
                activeOpacity={0.55}
                style={[styles.backBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <Ionicons name="chevron-back" size={20} color={colors.fg} style={{ marginRight: 1 }} />
              </Pressable>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={[styles.heading, { color: colors.fg }]}>
                  {meta.title}
                </Text>
                <Text style={[styles.sub, { color: colors.muted }]}>
                  {songs.length} songs{totalDurationLabel ? ` · ${totalDurationLabel}` : ""}
                </Text>
              </View>
            </View>

            {songs.length > 0 && (
              <View style={styles.actionRow}>
                <Pressable
                  onPress={() => playSong(songs[0], songs)}
                  activeOpacity={0.75}
                  style={[styles.actionBtn, { backgroundColor: colors.accent }]}
                >
                  <Ionicons name="play" size={16} color="#ffffff" />
                  <Text style={{ color: "#ffffff", fontSize: 14, fontWeight: "700" }}>Play</Text>
                </Pressable>
                <Pressable
                  onPress={handleShuffle}
                  activeOpacity={0.65}
                  style={[
                    styles.actionBtn,
                    { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
                  ]}
                >
                  <Ionicons name="shuffle" size={16} color={colors.fg} />
                  <Text style={{ color: colors.fg, fontSize: 14, fontWeight: "700" }}>Shuffle</Text>
                </Pressable>
                <DownloadCircleButton
                  allDownloaded={allDownloaded}
                  isDownloading={isDownloadingAny}
                  disabled={songs.length === 0}
                  size={42}
                  accentColor={colors.accent}
                  fgColor={colors.fg}
                  surfaceColor={colors.surface}
                  borderColor={colors.border}
                  onPress={handleDownloadPress}
                />
              </View>
            )}
          </View>
        }
        ListEmptyComponent={
          <Text style={{ color: colors.muted, fontSize: 13, textAlign: "center", marginTop: 32 }}>
            No songs available.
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
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 16 },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  heading: { fontSize: 23, fontWeight: "800", letterSpacing: -0.4 },
  sub: { fontSize: 12.5, marginTop: 2, fontVariant: ["tabular-nums"] },
  actionRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  actionBtn: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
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
