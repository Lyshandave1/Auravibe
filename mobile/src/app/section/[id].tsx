import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Image } from "expo-image";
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

const SECTION_META: Record<string, { title: string; key: keyof FeedData }> = {
  popular: { title: "Popular Right Now", key: "popular" },
  recommended: { title: "Recommended", key: "recommended" },
  fresh: { title: "Fresh Finds", key: "new_releases" },
};

const ROW_HEIGHT = 62;

interface SectionRowProps {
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

const SectionSongRow = React.memo(function SectionSongRow({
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

  const renderItem = useCallback(
    ({ item, index }: { item: Song; index: number }) => {
      const isCurrent = Boolean(currentSongId && String(item.id) === currentSongId);
      return (
        <View style={{ paddingHorizontal: 16 }}>
          <SectionSongRow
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
      <FlatList
        data={loading ? [] : songs}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        ListHeaderComponent={
          <View style={{ paddingTop: insets.top + 10, paddingHorizontal: 16, paddingBottom: 12 }}>
            <View style={styles.header}>
              <Pressable
                onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)"))}
                style={[styles.backBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <Ionicons name="arrow-back" size={18} color={colors.fg} />
              </Pressable>
              <View style={{ flex: 1 }}>
                <Text style={[styles.heading, { color: colors.fg }]}>{meta.title}</Text>
                <Text style={[styles.sub, { color: colors.muted }]}>
                  {songs.length} songs
                </Text>
              </View>
            </View>

            {songs.length > 0 && (
              <View style={styles.actionRow}>
                <Pressable
                  onPress={() => playSong(songs[0], songs)}
                  style={[styles.actionBtn, { backgroundColor: colors.accent }]}
                >
                  <Ionicons name="play" size={15} color="#ffffff" />
                  <Text style={{ color: "#ffffff", fontSize: 13, fontWeight: "700" }}>Play All</Text>
                </Pressable>
                <Pressable
                  onPress={handleShuffle}
                  style={[
                    styles.actionBtn,
                    { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
                  ]}
                >
                  <Ionicons name="shuffle" size={15} color={colors.fg} />
                  <Text style={{ color: colors.fg, fontSize: 13, fontWeight: "700" }}>Shuffle</Text>
                </Pressable>
              </View>
            )}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator size="small" color={colors.accent} style={{ marginTop: 40 }} />
          ) : (
            <Text style={{ color: colors.muted, fontSize: 13, textAlign: "center", marginTop: 32 }}>
              No songs available.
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
  header: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 14 },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  heading: { fontSize: 22, fontWeight: "800" },
  sub: { fontSize: 12, marginTop: 2, fontVariant: ["tabular-nums"] },
  actionRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 6 },
  actionBtn: {
    height: 36,
    paddingHorizontal: 18,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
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
