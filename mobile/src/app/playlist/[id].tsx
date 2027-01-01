import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  Modal,
  Pressable as RNPressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { api, formatDuration, resolveUrl } from "@/lib/api";
import { getMemCache, readCache, writeCache } from "@/lib/cache";
import { useAppTheme } from "@/context/theme-context";
import { useAppSheet } from "@/context/sheet-context";
import { useData } from "@/context/data-context";
import { prewarmTracks, usePlayer } from "@/context/player-context";
import { PlayingBars } from "@/components/playing-bars";
import { MiniPlayer } from "@/components/mini-player";
import { Tap as Pressable } from "@/components/tap";
import { FeedData, Song } from "@/types/api";

export default function PlaylistDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useAppTheme();
  const { showSheet } = useAppSheet();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const {
    playlists,
    history,
    addSongToPlaylist,
    removeSongFromPlaylist,
    renamePlaylist,
    deletePlaylist,
  } = useData();
  const { currentSong, isPlaying, playSong, togglePlayPause, openActionSheet, addToQueue } = usePlayer();

  const playlist = playlists.find((p) => String(p.id) === String(id));
  const plSongs = playlist?.songs || [];

  useEffect(() => {
    if (plSongs.length > 0) prewarmTracks(plSongs, 8);
  }, [playlist?.id, plSongs.length]);

  const [addQuery, setAddQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Song[]>([]);
  const [searching, setSearching] = useState(false);
  const [feedSongs, setFeedSongs] = useState<Song[]>(() => {
    const f = getMemCache<FeedData>("home_feed");
    return [...(f?.popular || []), ...(f?.recommended || [])];
  });
  const [renameOpen, setRenameOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const searchSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  // Hydrate real suggested songs from cache or live feed so "Find songs" is always populated immediately!
  useEffect(() => {
    if (feedSongs.length > 0) return;
    let cancelled = false;
    readCache<FeedData>("home_feed").then((cached) => {
      if (!cancelled && cached) {
        setFeedSongs([...(cached.popular || []), ...(cached.recommended || [])]);
      }
    });
    api
      .get<FeedData>("/content/feed", { timeout: 8000 })
      .then((res) => {
        if (!cancelled && res.data) {
          setFeedSongs([...(res.data.popular || []), ...(res.data.recommended || [])]);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [feedSongs.length]);

  const suggestedSongs = useMemo(() => {
    const seen = new Set<string>();
    const out: Song[] = [];
    const pool = [...history.map((h) => h.song).filter(Boolean), ...feedSongs];
    for (const s of pool) {
      if (!s?.id || seen.has(String(s.id))) continue;
      seen.add(String(s.id));
      out.push(s);
      if (out.length >= 12) break;
    }
    return out;
  }, [history, feedSongs]);

  const suggestedRef = useRef<Song[]>(suggestedSongs);
  suggestedRef.current = suggestedSongs;

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const clean = addQuery.trim();
    if (!clean) {
      abortRef.current?.abort();
      searchSeqRef.current += 1;
      setSearchResults([]);
      setSearching(false);
      return;
    }

    const qLower = clean.toLowerCase();
    const cacheKey = `search_v1_${qLower}`;
    const memHit = getMemCache<{ songs: Song[] }>(cacheKey);
    if (memHit?.songs?.length) {
      setSearchResults(memHit.songs);
      setSearching(false);
    } else {
      // Instant 0ms local matches from already-cached songs while live API fetches
      const localMatches = suggestedRef.current.filter(
        (s) =>
          s.title.toLowerCase().includes(qLower) ||
          s.artist.toLowerCase().includes(qLower) ||
          (s.album || "").toLowerCase().includes(qLower)
      );
      if (localMatches.length > 0) setSearchResults(localMatches);
    }

    const timer = setTimeout(async () => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const mySeq = ++searchSeqRef.current;

      if (!memHit) setSearching(true);
      try {
        const res = await api.get<{ songs?: Song[]; artists?: any[] }>("/music/search", {
          params: { q: clean, limit: 20 },
          signal: controller.signal,
        });
        if (mySeq !== searchSeqRef.current) return;
        const rawSongs = Array.isArray(res.data?.songs) ? res.data.songs : [];
        // Sort so exact/prefix title or artist matches always appear at the top
        const ranked = [...rawSongs].sort((a, b) => {
          const score = (s: Song) => {
            const t = (s.title || "").toLowerCase();
            const ar = (s.artist || "").toLowerCase();
            if (t === qLower || ar === qLower) return 3;
            if (t.startsWith(qLower) || ar.startsWith(qLower)) return 2;
            if (t.includes(qLower) || ar.includes(qLower)) return 1;
            return 0;
          };
          return score(b) - score(a);
        });
        setSearchResults(ranked);
        writeCache(cacheKey, { songs: ranked, artists: res.data?.artists || [] });
      } catch {
        if (mySeq !== searchSeqRef.current || controller.signal.aborted) return;
      } finally {
        if (mySeq === searchSeqRef.current) setSearching(false);
      }
    }, 160);

    return () => clearTimeout(timer);
  }, [addQuery]);

  const isPlayingThisPlaylist = Boolean(
    currentSong && plSongs.some((t) => String(t.id) === String(currentSong.id))
  );

  const openRenameModal = useCallback(() => {
    if (!playlist) return;
    setEditName(playlist.name);
    setEditDesc(playlist.description || "");
    setRenameOpen(true);
  }, [playlist]);

  const handlePlaylistOptions = () => {
    if (!playlist) return;
    showSheet({
      title: playlist.name,
      subtitle: `${plSongs.length} ${plSongs.length === 1 ? "song" : "songs"}`,
      actions: [
        {
          label: "Edit Playlist",
          icon: "create-outline",
          onPress: openRenameModal,
        },
        ...(plSongs.length > 0
          ? [
              {
                label: "Add to Queue",
                icon: "list-outline" as const,
                onPress: () => {
                  plSongs.forEach((s) => addToQueue(s, false));
                },
              },
            ]
          : []),
        {
          label: "Share Playlist",
          icon: "share-social-outline",
          onPress: () => {
            Share.share({
              message: `Check out my playlist "${playlist.name}" on Auravibe: https://auravibe-app.vercel.app/playlist/${encodeURIComponent(playlist.id)}`,
            }).catch(() => {});
          },
        },
        {
          label: "Delete Playlist",
          icon: "trash-outline",
          tone: "destructive",
          onPress: () => {
            showSheet({
              title: "Delete Playlist",
              subtitle: `Delete "${playlist.name}"? This cannot be undone.`,
              actions: [
                {
                  label: "Delete Playlist",
                  icon: "trash-outline",
                  tone: "destructive",
                  onPress: async () => {
                    const ok = await deletePlaylist(playlist.id);
                    if (ok) {
                      if (router.canGoBack()) router.back();
                      else router.replace("/(tabs)/library");
                    }
                  },
                },
              ],
            });
          },
        },
      ],
    });
  };

  const handleSaveRename = async () => {
    if (!playlist || !editName.trim()) return;
    await renamePlaylist(playlist.id, editName.trim(), editDesc.trim());
    setRenameOpen(false);
  };

  const cover =
    plSongs.length > 0
      ? resolveUrl(playlist?.coverUrl || playlist?.cover_url || plSongs[0]?.coverUrl)
      : "";
  const plSongIds = useMemo(() => new Set(plSongs.map((s) => String(s.id))), [plSongs]);
  const discoveryList = addQuery.trim().length > 0 ? searchResults : suggestedSongs;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingTop: insets.top + 14,
          paddingHorizontal: 16,
          paddingBottom: 140,
        }}
        keyboardShouldPersistTaps="handled"
        overScrollMode="never"
        showsVerticalScrollIndicator={false}
      >
        {/* Top Bar */}
        <View style={styles.topBar}>
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/library"))}
            style={[styles.backBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <Ionicons name="arrow-back" size={18} color={colors.fg} />
          </Pressable>
          <Text style={[styles.topLabel, { color: colors.muted }]}>PLAYLIST</Text>
          <Pressable
            onPress={handlePlaylistOptions}
            style={[styles.backBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <Ionicons name="ellipsis-horizontal" size={18} color={colors.fg} />
          </Pressable>
        </View>

        {/* Desktop-Matched Side-by-Side Playlist Hero */}
        <View style={styles.heroRow}>
          {cover ? (
            <Image source={{ uri: cover }} style={styles.cover} contentFit="cover" />
          ) : (
            <View
              style={[
                styles.cover,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  borderWidth: 1,
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                },
              ]}
            >
              <Ionicons name="musical-notes-outline" size={34} color={colors.muted} />
              <Text style={{ color: colors.muted, fontSize: 9, fontWeight: "700", letterSpacing: 1 }}>
                EMPTY COVER
              </Text>
            </View>
          )}

          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.heroTag, { color: colors.muted }]}>PLAYLIST</Text>
            <Text numberOfLines={2} style={[styles.title, { color: colors.fg }]}>
              {playlist?.name || "Playlist"}
            </Text>
            {playlist?.description ? (
              <Text numberOfLines={2} style={[styles.desc, { color: colors.muted }]}>
                {playlist.description}
              </Text>
            ) : null}
            <Text style={[styles.meta, { color: colors.muted }]}>
              {plSongs.length} {plSongs.length === 1 ? "song" : "songs"}
            </Text>
          </View>
        </View>

        {/* Sleek Controls Row (Matches Desktop: Play + Shuffle + Edit + ⋯) */}
        <View style={styles.controlsRow}>
          <Pressable
            disabled={plSongs.length === 0}
            onPress={() => {
              if (!plSongs.length) return;
              if (isPlayingThisPlaylist) togglePlayPause();
              else playSong(plSongs[0], plSongs);
            }}
            style={[
              styles.compactPill,
              {
                backgroundColor: colors.accent,
                opacity: plSongs.length === 0 ? 0.45 : 1,
              },
            ]}
          >
            <Ionicons
              name={isPlayingThisPlaylist && isPlaying ? "pause" : "play"}
              size={13}
              color="#ffffff"
              style={!(isPlayingThisPlaylist && isPlaying) ? { marginLeft: 1 } : undefined}
            />
            <Text style={{ color: "#ffffff", fontSize: 13, fontWeight: "700" }}>
              {isPlayingThisPlaylist && isPlaying ? "Pause" : "Play"}
            </Text>
          </Pressable>

          <Pressable
            disabled={plSongs.length === 0}
            onPress={() => {
              if (!plSongs.length) return;
              const shuffled = [...plSongs];
              for (let i = shuffled.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
              }
              playSong(shuffled[0], shuffled);
            }}
            style={[
              styles.compactPill,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                borderWidth: 1,
                opacity: plSongs.length === 0 ? 0.45 : 1,
              },
            ]}
          >
            <Ionicons name="shuffle" size={14} color={colors.fg} />
            <Text style={{ color: colors.fg, fontSize: 13, fontWeight: "700" }}>Shuffle</Text>
          </Pressable>

          <Pressable onPress={openRenameModal} hitSlop={10} style={styles.plainIconBtn}>
            <Ionicons name="pencil-outline" size={18} color={colors.muted} />
          </Pressable>
        </View>

        {/* Playlist Tracks OR Desktop-Matched Dashed Empty Box */}
        {plSongs.length > 0 ? (
          <View style={{ gap: 2, marginBottom: 24 }}>
            {plSongs.map((song, idx) => {
              const sCover = resolveUrl(song.coverUrl);
              const isCurrent = Boolean(currentSong && String(currentSong.id) === String(song.id));
              return (
                <Pressable
                  key={`${song.id}-${idx}`}
                  onPress={() => {
                    if (isCurrent) togglePlayPause();
                    else playSong(song, plSongs);
                  }}
                  style={[
                    styles.trackRow,
                    isCurrent && { backgroundColor: colors.surfaceAlt },
                  ]}
                >
                  <View style={styles.rankWrap}>
                    {isCurrent ? (
                      <PlayingBars playing={isPlaying} color={colors.accent} />
                    ) : (
                      <Text numberOfLines={1} style={[styles.rank, { color: colors.muted }]}>
                        {idx + 1}
                      </Text>
                    )}
                  </View>
                  {sCover ? (
                    <Image source={{ uri: sCover }} style={styles.art} contentFit="cover" />
                  ) : (
                    <View style={[styles.art, { backgroundColor: colors.surfaceAlt }]} />
                  )}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      numberOfLines={1}
                      style={[styles.songTitle, { color: isCurrent ? colors.accent : colors.fg }]}
                    >
                      {song.title}
                    </Text>
                    <Text numberOfLines={1} style={[styles.songSub, { color: colors.muted }]}>
                      {song.artist}
                    </Text>
                  </View>
                  <Text style={[styles.durText, { color: colors.muted }]}>
                    {formatDuration(song.duration)}
                  </Text>
                  <Pressable
                    onPress={(e) => {
                      e.stopPropagation();
                      openActionSheet(song, {
                        playlistId: playlist?.id,
                        playlistName: playlist?.name,
                      });
                    }}
                    hitSlop={10}
                    style={styles.moreBtn}
                  >
                    <Ionicons name="ellipsis-horizontal" size={18} color={colors.muted} />
                  </Pressable>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <View style={styles.emptyBox}>
            <Ionicons name="list-outline" size={32} color={colors.accent} />
            <Text style={[styles.emptyTitle, { color: colors.fg }]}>This playlist is empty</Text>
            <Text style={[styles.emptySub, { color: colors.muted }]}>
              Find and add your favorite songs below to start building your custom playlist.
            </Text>
          </View>
        )}

        {/* Find Songs for Your Playlist (Matches Desktop: Auto-populated suggestions + live search!) */}
        <View style={styles.addSection}>
          <Text style={[styles.addTitle, { color: colors.fg }]}>
            <Text style={{ color: colors.accent }}>✦ </Text>Find songs for your playlist
          </Text>
          <Text style={[styles.addSub, { color: colors.muted }]}>
            Search for artists or songs to add directly to this playlist.
          </Text>

          <View
            style={[
              styles.searchWrap,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Ionicons name="search" size={16} color={colors.muted} />
            <TextInput
              value={addQuery}
              onChangeText={setAddQuery}
              onSubmitEditing={() => Keyboard.dismiss()}
              placeholder="Search songs or artists..."
              placeholderTextColor={colors.muted}
              returnKeyType="search"
              style={[styles.searchInput, { color: colors.fg }]}
            />
            {searching ? (
              <ActivityIndicator size="small" color={colors.accent} />
            ) : addQuery.length > 0 ? (
              <Pressable onPress={() => setAddQuery("")} hitSlop={8}>
                <Ionicons name="close-circle" size={16} color={colors.muted} />
              </Pressable>
            ) : null}
          </View>

          <View style={{ gap: 2 }}>
            {discoveryList.map((song, idx) => {
              const inPl = plSongIds.has(String(song.id));
              const sCover = resolveUrl(song.coverUrl);
              return (
                <View key={`${song.id}-${idx}`} style={styles.suggestRow}>
                  {sCover ? (
                    <Image source={{ uri: sCover }} style={styles.art} contentFit="cover" />
                  ) : (
                    <View style={[styles.art, { backgroundColor: colors.surfaceAlt }]} />
                  )}
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text numberOfLines={1} style={[styles.songTitle, { color: colors.fg }]}>
                      {song.title}
                    </Text>
                    <Text numberOfLines={1} style={[styles.songSub, { color: colors.muted }]}>
                      {song.artist}
                      {song.album ? ` · ${song.album}` : ""}
                    </Text>
                  </View>
                  <Text style={[styles.durText, { color: colors.muted }]}>
                    {formatDuration(song.duration)}
                  </Text>
                  <Pressable
                    onPress={() => {
                      if (!playlist) return;
                      if (inPl) removeSongFromPlaylist(playlist.id, String(song.id));
                      else addSongToPlaylist(playlist.id, song);
                    }}
                    hitSlop={8}
                    style={[
                      styles.addBtn,
                      {
                        backgroundColor: inPl ? colors.accent : "transparent",
                        borderColor: inPl ? colors.accent : colors.border,
                      },
                    ]}
                  >
                    <Ionicons
                      name={inPl ? "checkmark" : "add"}
                      size={17}
                      color={inPl ? "#ffffff" : colors.fg}
                    />
                  </Pressable>
                </View>
              );
            })}
            {discoveryList.length === 0 && !searching && addQuery.trim().length > 0 && (
              <Text style={{ color: colors.muted, fontSize: 13, textAlign: "center", marginTop: 12 }}>
                No songs found for &ldquo;{addQuery}&rdquo;.
              </Text>
            )}
          </View>
        </View>
      </ScrollView>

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

      <Modal visible={renameOpen} transparent statusBarTranslucent animationType="fade" onRequestClose={() => setRenameOpen(false)}>
        <RNPressable style={styles.modalBackdrop} onPress={() => setRenameOpen(false)}>
          <RNPressable
            onPress={(e) => e.stopPropagation()}
            style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            {/* Header: Edit Playlist + Close X */}
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.fg }]}>Edit Playlist</Text>
              <Pressable onPress={() => setRenameOpen(false)} hitSlop={10}>
                <Ionicons name="close" size={20} color={colors.muted} />
              </Pressable>
            </View>

            {/* Body: Playlist Cover on Left + NAME & DESCRIPTION on Right */}
            <View style={styles.modalBodyRow}>
              {cover ? (
                <Image source={{ uri: cover }} style={styles.modalCover} contentFit="cover" />
              ) : (
                <View
                  style={[
                    styles.modalCover,
                    {
                      backgroundColor: colors.bg,
                      borderColor: colors.border,
                      borderWidth: 1,
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 4,
                    },
                  ]}
                >
                  <Ionicons name="musical-notes-outline" size={28} color={colors.muted} />
                  <Text style={{ color: colors.muted, fontSize: 8, fontWeight: "700", letterSpacing: 0.8 }}>
                    EMPTY COVER
                  </Text>
                </View>
              )}

              <View style={{ flex: 1, gap: 10 }}>
                <View>
                  <Text style={[styles.fieldLabel, { color: colors.muted }]}>NAME</Text>
                  <TextInput
                    value={editName}
                    onChangeText={setEditName}
                    placeholder="Playlist name"
                    placeholderTextColor={colors.muted}
                    style={[
                      styles.modalInput,
                      { backgroundColor: colors.bg, borderColor: colors.accent, color: colors.fg },
                    ]}
                  />
                </View>

                <View>
                  <Text style={[styles.fieldLabel, { color: colors.muted }]}>DESCRIPTION</Text>
                  <TextInput
                    value={editDesc}
                    onChangeText={setEditDesc}
                    placeholder="Add an optional description"
                    placeholderTextColor={colors.muted}
                    multiline
                    numberOfLines={3}
                    textAlignVertical="top"
                    style={[
                      styles.modalTextarea,
                      { backgroundColor: colors.bg, borderColor: colors.border, color: colors.fg },
                    ]}
                  />
                </View>
              </View>
            </View>

            {/* Right-Aligned Footer: Cancel + Rose Save Pill */}
            <View style={styles.modalFooter}>
              <Pressable onPress={() => setRenameOpen(false)} style={styles.modalCancelBtn}>
                <Text style={{ color: colors.muted, fontWeight: "700", fontSize: 13 }}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleSaveRename}
                style={[styles.modalSavePill, { backgroundColor: colors.accent }]}
              >
                <Text style={{ color: "#ffffff", fontWeight: "700", fontSize: 13 }}>Save</Text>
              </Pressable>
            </View>
          </RNPressable>
        </RNPressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 22 },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  topLabel: { fontSize: 12, fontWeight: "700", letterSpacing: 1.2 },
  heroRow: { flexDirection: "row", alignItems: "center", gap: 16, marginBottom: 16 },
  cover: { width: 112, height: 112, borderRadius: 16 },
  heroTag: { fontSize: 10, fontWeight: "700", letterSpacing: 1.1 },
  title: { fontSize: 26, fontWeight: "800", marginTop: 2 },
  desc: { fontSize: 12, marginTop: 3, lineHeight: 17 },
  meta: { fontSize: 12, marginTop: 4, fontVariant: ["tabular-nums"] },
  controlsRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 18 },
  compactPill: {
    height: 36,
    paddingHorizontal: 18,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  plainIconBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyBox: {
    paddingTop: 34,
    paddingBottom: 24,
    paddingHorizontal: 20,
    alignItems: "center",
    gap: 6,
    marginBottom: 14,
  },
  emptyTitle: { fontSize: 16, fontWeight: "800" },
  emptySub: { fontSize: 12, textAlign: "center", lineHeight: 18 },
  trackRow: {
    height: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 6,
    borderRadius: 12,
  },
  rankWrap: { width: 28, alignItems: "center", justifyContent: "center" },
  rank: { fontSize: 12, fontWeight: "700", fontVariant: ["tabular-nums"] },
  art: { width: 42, height: 42, borderRadius: 8 },
  songTitle: { fontSize: 13, fontWeight: "700" },
  songSub: { fontSize: 12, marginTop: 2 },
  durText: { fontSize: 12, fontVariant: ["tabular-nums"], marginHorizontal: 2 },
  moreBtn: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  addSection: { paddingTop: 14 },
  addTitle: { fontSize: 16, fontWeight: "800" },
  addSub: { fontSize: 12, marginTop: 3, marginBottom: 12 },
  searchWrap: {
    height: 42,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
  },
  searchInput: { flex: 1, fontSize: 13, paddingVertical: 0 },
  suggestRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 6,
    paddingVertical: 8,
    borderRadius: 12,
  },
  addBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.62)",
    justifyContent: "center",
    padding: 18,
  },
  modalCard: { borderRadius: 20, borderWidth: 1, padding: 18, gap: 14 },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  modalTitle: { fontSize: 17, fontWeight: "800" },
  modalBodyRow: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: 14,
  },
  modalCover: {
    width: 118,
    minHeight: 136,
    borderRadius: 12,
    marginTop: 18,
  },
  fieldLabel: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1,
    marginBottom: 5,
  },
  modalInput: {
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13,
  },
  modalTextarea: {
    minHeight: 68,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
  },
  modalFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 14,
    marginTop: 2,
  },
  modalCancelBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  modalSavePill: {
    paddingHorizontal: 22,
    height: 36,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
  },
});
