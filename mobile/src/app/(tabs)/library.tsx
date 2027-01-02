import React, { useCallback, useDeferredValue, useMemo, useRef, useState } from "react";
import {
  Modal,
  Pressable as RNPressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { Image } from "expo-image";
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
import { useAuth } from "@/context/auth-context";
import { PlayingBars } from "@/components/playing-bars";
import { Tap as Pressable } from "@/components/tap";
import { Song } from "@/types/api";

const LIB_TABS = ["Recently Played", "Favorites", "Downloads", "Playlists", "Albums", "Artists"] as const;
type LibTab = (typeof LIB_TABS)[number];

interface LibrarySongRowProps {
  song: Song;
  index: number;
  active: boolean;
  isPlaying: boolean;
  isDownloaded?: boolean;
  downloadProgress?: number;
  fgColor: string;
  mutedColor: string;
  accentColor: string;
  surfaceAltColor: string;
  borderColor: string;
  onPress: (song: Song, active: boolean) => void;
  onMore: (song: Song) => void;
}

const LibrarySongRow = React.memo(function LibrarySongRow({
  song,
  active,
  isPlaying,
  isDownloaded,
  downloadProgress,
  fgColor,
  mutedColor,
  accentColor,
  surfaceAltColor,
  borderColor,
  onPress,
  onMore,
}: LibrarySongRowProps) {
  const cover = resolveUrl(song.coverUrl);
  return (
    <View>
      <Pressable onPress={() => onPress(song, active)} style={styles.songRow}>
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
          {active && (
            <View style={styles.artPlayingOverlay}>
              <PlayingBars playing={isPlaying} color="#ffffff" />
            </View>
          )}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            numberOfLines={1}
            style={[styles.songTitle, { color: active ? accentColor : fgColor }]}
          >
            {song.title}
          </Text>
          <Text numberOfLines={1} style={[styles.songSub, { color: mutedColor }]}>
            {song.artist}
          </Text>
        </View>
        {typeof downloadProgress === "number" ? (
          <Ionicons
            name="cloud-download-outline"
            size={14}
            color={mutedColor}
            style={{ marginRight: 2, opacity: 0.7 }}
          />
        ) : isDownloaded ? (
          <Ionicons name="cloud-done" size={14} color={accentColor} style={{ marginRight: 2 }} />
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

export default function LibraryScreen() {
  const { colors, mode } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const gridCardWidth = Math.max(120, Math.floor((screenWidth - 32 - 12) / 2));
  const plImgSize = Math.max(100, gridCardWidth - 20);
  const router = useRouter();
  const { tab: initialTabParam } = useLocalSearchParams<{ tab?: string }>();
  const { user } = useAuth();
  const { favorites, followedArtists, playlists, history, refreshUserData, createPlaylist } = useData();
  const { downloadedSongs, activeDownloadSongs, downloadedIds, downloadingMap } = useOffline();
  const { currentSong, isPlaying, playSong, togglePlayPause, openActionSheet } = usePlayer();

  const [tab, setTab] = useState<LibTab>("Recently Played");
  const deferredTab = useDeferredValue(tab);

  React.useEffect(() => {
    if (initialTabParam && (LIB_TABS as readonly string[]).includes(initialTabParam)) {
      setTab(initialTabParam as LibTab);
    }
  }, [initialTabParam]);
  const [filterText, setFilterText] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [plName, setPlName] = useState("");
  const [plDesc, setPlDesc] = useState("");

  const historySongs = useMemo(() => {
    const seenIds = new Set<string>();
    const seenTitles = new Set<string>();
    const out: Song[] = [];
    for (const h of history) {
      const s = h.song;
      if (!s?.id) continue;
      const idKey = String(s.id);
      const titleKey = `${(s.title || "").toLowerCase().trim()}::${(s.artist || "").toLowerCase().trim()}`;
      if (seenIds.has(idKey) || (s.title && seenTitles.has(titleKey))) continue;
      seenIds.add(idKey);
      if (s.title) seenTitles.add(titleKey);
      out.push(s);
    }
    return out;
  }, [history]);

  const allSongs = useMemo(() => {
    const seenIds = new Set<string>();
    const seenTitles = new Set<string>();
    const out: Song[] = [];
    const playlistSongs = playlists.flatMap((p) => p.songs || []);
    for (const s of [...favorites, ...downloadedSongs, ...playlistSongs, ...historySongs]) {
      if (!s?.id) continue;
      const idKey = String(s.id);
      const titleKey = `${(s.title || "").toLowerCase().trim()}::${(s.artist || "").toLowerCase().trim()}`;
      if (seenIds.has(idKey) || (s.title && seenTitles.has(titleKey))) continue;
      seenIds.add(idKey);
      if (s.title) seenTitles.add(titleKey);
      out.push(s);
    }
    return out;
  }, [favorites, downloadedSongs, playlists, historySongs]);

  const albums = useMemo(() => {
    const map = new Map<string, { title: string; artist: string; coverUrl: string; songs: Song[] }>();
    for (const s of allSongs) {
      const key = `${s.album || s.title}__${s.artist}`;
      if (!map.has(key)) {
        map.set(key, {
          title: s.album || s.title,
          artist: s.artist,
          coverUrl: s.coverUrl,
          songs: [s],
        });
      } else {
        map.get(key)!.songs.push(s);
      }
    }
    return Array.from(map.values());
  }, [allSongs]);

  // Strictly show ONLY real followed artists from /api/artists/followed (zero history fallback)
  const artists = useMemo(() => {
    const map = new Map<string, { name: string; coverUrl: string }>();
    for (const fa of followedArtists) {
      if (fa.name) {
        const key = fa.name.toLowerCase();
        if (!map.has(key)) {
          map.set(key, {
            name: fa.name,
            coverUrl: fa.coverUrl || "",
          });
        }
      }
    }
    return Array.from(map.values());
  }, [followedArtists]);

  const displayedSongs = useMemo(() => {
    const combinedDownloads =
      activeDownloadSongs.length > 0
        ? [
            ...activeDownloadSongs.filter((s) => !downloadedIds.has(String(s.id))),
            ...downloadedSongs,
          ]
        : downloadedSongs;
    const base =
      deferredTab === "Downloads"
        ? combinedDownloads
        : deferredTab === "Favorites"
          ? favorites
          : historySongs;
    const q = filterText.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (s) => s.title.toLowerCase().includes(q) || s.artist.toLowerCase().includes(q)
    );
  }, [deferredTab, activeDownloadSongs, downloadedIds, downloadedSongs, favorites, historySongs, filterText]);

  const displayedSongsRef = useRef<Song[]>(displayedSongs);
  displayedSongsRef.current = displayedSongs;

  // Pre-decode all Library covers & artist portraits into Glide RAM+Disk so every tab switch is 0ms instant
  React.useEffect(() => {
    const urls: Array<string | undefined> = [];
    for (const a of albums.slice(0, 16)) urls.push(a.coverUrl);
    for (const p of playlists.slice(0, 12)) urls.push(p.songs?.[0]?.coverUrl || p.coverUrl || p.cover_url);
    for (const ar of artists.slice(0, 16)) urls.push(ar.coverUrl);
    for (const s of allSongs.slice(0, 20)) urls.push(s.coverUrl);
    if (urls.length > 0) prefetchImages(urls, 40);
  }, [albums, playlists, artists, allSongs]);

  // Eagerly hydrate & prefetch up to 16 followed artists in background batches as soon as Library loads
  // so tapping ANY followed artist in Library -> Artists opens in 0ms with zero loading spinner!
  React.useEffect(() => {
    if (artists.length === 0) return;
    let cancelled = false;
    const targets = artists.slice(0, 16);

    (async () => {
      const missing: Array<{ name: string; key: string }> = [];
      for (const a of targets) {
        const key = `artist_${a.name.toLowerCase()}`;
        if (getMemCache(key)) continue;
        const disk = await readCache<any>(key);
        if (cancelled) return;
        if (disk && ((disk.songs && disk.songs.length > 0) || (disk.topTracks && disk.topTracks.length > 0))) {
          const list = disk.songs || disk.topTracks || [];
          prefetchImages([disk.image || disk.imageUrl || disk.picture, ...list.slice(0, 6).map((s: any) => s.coverUrl)], 8);
          continue;
        }
        missing.push({ name: a.name, key });
      }

      // Fetch missing artist profiles in quiet batches of 3
      for (let i = 0; i < missing.length && !cancelled; i += 3) {
        const batch = missing.slice(i, i + 3);
        await Promise.allSettled(
          batch.map((item) =>
            api
              .get(`/music/artist/${encodeURIComponent(item.name)}`, { timeout: 8000 })
              .then((res) => {
                if (!cancelled && res.data) {
                  writeCache(item.key, res.data);
                  const list = res.data.songs || res.data.topTracks || [];
                  prefetchImages(
                    [res.data.image || res.data.imageUrl || res.data.picture, ...list.slice(0, 6).map((s: any) => s.coverUrl)],
                    8
                  );
                }
              })
              .catch(() => {})
          )
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [artists]);

  // Pre-warm visible tracks per Library tab so EVERY tab feels 100% instant
  React.useEffect(() => {
    if (tab === "Albums") {
      const albumLeads = albums.slice(0, 6).map((a) => a.songs[0]).filter(Boolean);
      if (albumLeads.length > 0) prewarmTracks(albumLeads, 6);
    } else if (tab === "Playlists") {
      const plLeads = playlists.slice(0, 6).map((p) => p.songs?.[0]).filter(Boolean) as Song[];
      if (plLeads.length > 0) prewarmTracks(plLeads, 6);
    } else if (tab === "Recently Played" || tab === "Favorites") {
      if (displayedSongs.length > 0) prewarmTracks(displayedSongs, 8);
    }
  }, [tab, displayedSongs, albums, playlists]);

  const currentSongId = currentSong ? String(currentSong.id) : "";

  const handleTrackPress = useCallback(
    (song: Song, active: boolean) => {
      if (active) togglePlayPause();
      else playSong(song, displayedSongsRef.current);
    },
    [playSong, togglePlayPause]
  );

  const handlePlayAll = useCallback(() => {
    const list = displayedSongsRef.current;
    if (list.length > 0) playSong(list[0], list);
  }, [playSong]);

  const handleShuffle = useCallback(() => {
    const list = displayedSongsRef.current;
    if (list.length === 0) return;
    const shuffled = [...list];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    playSong(shuffled[0], shuffled);
  }, [playSong]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await Promise.race([
      refreshUserData(),
      new Promise((resolve) => setTimeout(resolve, 2500)),
    ]);
    setRefreshing(false);
  };

  const handleCreatePlaylist = async () => {
    if (!plName.trim()) return;
    await createPlaylist(plName.trim(), plDesc.trim());
    setPlName("");
    setPlDesc("");
    setCreateOpen(false);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: 10,
          paddingHorizontal: 16,
          paddingBottom: insets.bottom + (currentSong ? 132 : 68),
        }}
        showsVerticalScrollIndicator={false}
        overScrollMode="never"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.accent}
            progressViewOffset={8}
          />
        }
      >
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={[styles.heading, { color: colors.fg }]}>Library</Text>
            <Text style={[styles.sub, { color: colors.muted }]}>
              {allSongs.length} songs · {playlists.length} playlists
            </Text>
          </View>
        </View>

        {/* Scrollable Monochrome Pill Tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          overScrollMode="never"
          keyboardShouldPersistTaps="handled"
          style={{ flexGrow: 0 }}
          contentContainerStyle={{ gap: 8, paddingTop: 10, paddingBottom: 8, alignItems: "center" }}
        >
          {LIB_TABS.map((t) => {
            const active = tab === t;
            return (
              <Pressable
                key={t}
                hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                activeOpacity={0.6}
                onPress={() => {
                  if (t === tab) return;
                  setTab(t);
                  if (filterText) setFilterText("");
                }}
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
                  {t}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {!user && deferredTab !== "Downloads" ? (
          <View style={styles.emptyBox}>
            <Ionicons name="musical-notes-outline" size={40} color={colors.muted} />
            <Text style={[styles.emptyTitle, { color: colors.fg }]}>Sign in to view your Library</Text>
            <Text style={[styles.emptySub, { color: colors.muted }]}>
              Go to the Profile tab to sign in and sync your Favorites, Playlists, and History.
            </Text>
            <Pressable
              onPress={() => router.push("/(tabs)/profile")}
              style={[styles.primaryPill, { backgroundColor: colors.accent }]}
            >
              <Text style={{ color: "#fff", fontSize: 13, fontWeight: "700" }}>Open Profile</Text>
            </Pressable>
          </View>
        ) : deferredTab === "Playlists" ? (
          <View style={styles.grid2}>
            {playlists.map((pl) => {
              const count = pl.songCount ?? pl.song_count ?? pl.songs?.length ?? 0;
              const cover =
                count > 0
                  ? resolveUrl(pl.songs?.[0]?.coverUrl || pl.coverUrl || pl.cover_url)
                  : "";
              return (
                <Pressable
                  key={pl.id}
                  onPress={() => router.push({ pathname: "/playlist/[id]", params: { id: pl.id } })}
                  style={[
                    styles.plCard,
                    { width: gridCardWidth, backgroundColor: colors.surface, borderColor: colors.border },
                  ]}
                >
                  {cover ? (
                    <Image
                      source={{ uri: cover }}
                      style={[
                        styles.plImg,
                        { width: plImgSize, height: plImgSize, backgroundColor: colors.surfaceAlt },
                      ]}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                      transition={0}
                    />
                  ) : (
                    <View
                      style={[
                        styles.plImg,
                        {
                          width: plImgSize,
                          height: plImgSize,
                          backgroundColor: colors.surfaceAlt,
                          alignItems: "center",
                          justifyContent: "center",
                        },
                      ]}
                    >
                      <Ionicons name="musical-notes" size={32} color={colors.muted} />
                    </View>
                  )}
                  <Text numberOfLines={1} style={[styles.cardTitle, { color: colors.fg }]}>
                    {pl.name}
                  </Text>
                  <Text style={[styles.cardSub, { color: colors.muted }]}>
                    {count} {count === 1 ? "song" : "songs"}
                  </Text>
                </Pressable>
              );
            })}
            <Pressable
              onPress={() => setCreateOpen(true)}
              style={[styles.createCard, { width: gridCardWidth, borderColor: colors.border }]}
            >
              <View style={[styles.plusCircle, { backgroundColor: colors.accentSoft }]}>
                <Ionicons name="add" size={24} color={colors.accent} />
              </View>
              <Text style={{ color: colors.fg, fontSize: 13, fontWeight: "700" }}>Create Playlist</Text>
            </Pressable>
          </View>
        ) : deferredTab === "Albums" ? (
          albums.length > 0 ? (
            <View style={styles.grid2}>
              {albums.map((alb, idx) => {
                const cover = resolveUrl(alb.coverUrl);
                return (
                  <Pressable
                    key={`${alb.title}-${idx}`}
                    onPress={() => playSong(alb.songs[0], alb.songs)}
                    style={{ width: gridCardWidth }}
                  >
                    {cover ? (
                      <Image
                        source={{ uri: cover }}
                        style={[
                          styles.albumImg,
                          {
                            width: gridCardWidth,
                            height: gridCardWidth,
                            backgroundColor: colors.surfaceAlt,
                          },
                        ]}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        transition={0}
                      />
                    ) : (
                      <View
                        style={[
                          styles.albumImg,
                          {
                            width: gridCardWidth,
                            height: gridCardWidth,
                            backgroundColor: colors.surfaceAlt,
                            alignItems: "center",
                            justifyContent: "center",
                          },
                        ]}
                      >
                        <Ionicons name="disc-outline" size={34} color={colors.muted} />
                      </View>
                    )}
                    <Text numberOfLines={1} style={[styles.cardTitle, { color: colors.fg }]}>
                      {alb.title}
                    </Text>
                    <Text numberOfLines={1} style={[styles.cardSub, { color: colors.muted }]}>
                      {alb.artist}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <View style={styles.emptySongsBox}>
              <Ionicons name="disc-outline" size={36} color={colors.muted} />
              <Text style={{ color: colors.fg, fontSize: 15, fontWeight: "700", textAlign: "center" }}>
                No albums yet
              </Text>
              <Text style={{ color: colors.muted, fontSize: 12, textAlign: "center" }}>
                Songs you play or favorite will organize their albums here.
              </Text>
            </View>
          )
        ) : deferredTab === "Artists" ? (
          artists.length > 0 ? (
            <View style={styles.grid2}>
              {artists.map((a) => {
                const pic = resolveUrl(a.coverUrl);
                return (
                  <Pressable
                    key={a.name}
                    onPress={() =>
                      router.push({ pathname: "/artist/[name]", params: { name: a.name, image: pic } })
                    }
                    style={[styles.artistCard, { width: gridCardWidth }]}
                  >
                    {pic ? (
                      <Image
                        source={{ uri: pic }}
                        style={[styles.artistImg, { backgroundColor: colors.surfaceAlt }]}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        transition={0}
                      />
                    ) : (
                      <View
                        style={[
                          styles.artistImg,
                          { backgroundColor: colors.surfaceAlt, alignItems: "center", justifyContent: "center" },
                        ]}
                      >
                        <Text style={{ color: colors.fg, fontSize: 22, fontWeight: "800" }}>
                          {a.name.slice(0, 2).toUpperCase()}
                        </Text>
                      </View>
                    )}
                    <Text numberOfLines={1} style={[styles.cardTitle, { color: colors.fg, textAlign: "center" }]}>
                      {a.name}
                    </Text>
                    <Text style={[styles.cardSub, { color: colors.accent }]}>Following</Text>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <View style={styles.emptySongsBox}>
              <Ionicons name="people-outline" size={36} color={colors.muted} />
              <Text style={{ color: colors.fg, fontSize: 15, fontWeight: "700", textAlign: "center" }}>
                No followed artists yet
              </Text>
              <Text style={{ color: colors.muted, fontSize: 12, textAlign: "center" }}>
                Follow your favorite artists to see them here.
              </Text>
            </View>
          )
        ) : (
          <>
            {/* Clean Full-Width Library Search (No sort/filter button beside it) */}
            <TextInput
              value={filterText}
              onChangeText={setFilterText}
              placeholder={`Search in ${tab.toLowerCase()}...`}
              placeholderTextColor={colors.muted}
              style={[
                styles.filterInput,
                { backgroundColor: colors.surface, borderColor: colors.border, color: colors.fg },
              ]}
            />

            {/* Sleek Compact Play & Shuffle Pills (Matches Desktop Library!) */}
            {displayedSongs.length > 0 && (
              <View style={styles.actionRow}>
                <Pressable
                  onPress={handlePlayAll}
                  hitSlop={8}
                  activeOpacity={0.58}
                  style={[styles.compactPill, { backgroundColor: colors.accent }]}
                >
                  <Ionicons name="play" size={13} color="#ffffff" style={{ marginLeft: 1 }} />
                  <Text style={{ color: "#ffffff", fontSize: 13, fontWeight: "700" }}>Play</Text>
                </Pressable>
                <Pressable
                  onPress={handleShuffle}
                  hitSlop={8}
                  activeOpacity={0.58}
                  style={[
                    styles.compactPill,
                    { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 },
                  ]}
                >
                  <Ionicons name="shuffle" size={14} color={colors.fg} />
                  <Text style={{ color: colors.fg, fontSize: 13, fontWeight: "700" }}>Shuffle</Text>
                </Pressable>
              </View>
            )}

            {/* Clean Borderless Song Rows (Memoized for instant playback — NO Star button) */}
            {displayedSongs.length > 0 ? (
              <View style={{ gap: 2 }}>
                {displayedSongs.map((song, idx) => {
                  const sid = String(song.id);
                  const active = Boolean(currentSongId && sid === currentSongId);
                  return (
                    <LibrarySongRow
                      key={sid}
                      song={song}
                      index={idx}
                      active={active}
                      isPlaying={active && isPlaying}
                      isDownloaded={downloadedIds.has(sid)}
                      downloadProgress={downloadingMap[sid]}
                      fgColor={colors.fg}
                      mutedColor={colors.muted}
                      accentColor={colors.accent}
                      surfaceAltColor={colors.surfaceAlt}
                      borderColor={colors.border}
                      onPress={handleTrackPress}
                      onMore={openActionSheet}
                    />
                  );
                })}
              </View>
            ) : deferredTab === "Downloads" ? (
              <View style={styles.emptySongsBox}>
                <Ionicons name="cloud-download-outline" size={38} color={colors.muted} />
                <Text style={{ color: colors.fg, fontSize: 15, fontWeight: "700", textAlign: "center" }}>
                  No downloads yet
                </Text>
                <Text style={{ color: colors.muted, fontSize: 12.5, textAlign: "center", paddingHorizontal: 24 }}>
                  Download songs or playlists from the ⋯ menu to listen offline anytime.
                </Text>
              </View>
            ) : (
              <View style={styles.emptySongsBox}>
                <Ionicons name="musical-notes-outline" size={34} color={colors.muted} />
                <Text style={{ color: colors.muted, fontSize: 14, fontWeight: "600", textAlign: "center" }}>
                  No songs here yet.
                </Text>
              </View>
            )}
          </>
        )}
      </ScrollView>

      {/* Create Playlist Modal */}
      <Modal visible={createOpen} transparent animationType="fade" onRequestClose={() => setCreateOpen(false)}>
        <RNPressable style={styles.modalBackdrop} onPress={() => setCreateOpen(false)}>
          <RNPressable
            onPress={(e) => e.stopPropagation()}
            style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <Text style={[styles.modalTitle, { color: colors.fg }]}>New Playlist</Text>
            <TextInput
              value={plName}
              onChangeText={setPlName}
              placeholder="Playlist name"
              placeholderTextColor={colors.muted}
              style={[styles.modalInput, { backgroundColor: colors.bg, borderColor: colors.border, color: colors.fg }]}
            />
            <TextInput
              value={plDesc}
              onChangeText={setPlDesc}
              placeholder="Description (optional)"
              placeholderTextColor={colors.muted}
              style={[styles.modalInput, { backgroundColor: colors.bg, borderColor: colors.border, color: colors.fg }]}
            />
            <View style={{ flexDirection: "row", gap: 10, marginTop: 6 }}>
              <Pressable
                onPress={() => setCreateOpen(false)}
                style={[styles.actionBtn, { backgroundColor: colors.bg, borderColor: colors.border, borderWidth: 1 }]}
              >
                <Text style={{ color: colors.fg, fontWeight: "700", fontSize: 13 }}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleCreatePlaylist}
                style={[styles.actionBtn, { backgroundColor: colors.accent }]}
              >
                <Text style={{ color: "#fff", fontWeight: "700", fontSize: 13 }}>Create</Text>
              </Pressable>
            </View>
          </RNPressable>
        </RNPressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 },
  heading: { fontSize: 28, fontWeight: "800", letterSpacing: -0.5 },
  sub: { fontSize: 12.5, marginTop: 2, fontVariant: ["tabular-nums"] },
  monoPill: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
  filterInput: {
    height: 42,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    fontSize: 14,
    marginVertical: 8,
  },
  actionRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 14 },
  compactPill: {
    flex: 1,
    height: 42,
    paddingHorizontal: 18,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  actionBtn: {
    flex: 1,
    height: 40,
    borderRadius: 999,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  songRow: {
    height: 62,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 0,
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
    marginLeft: 58,
  },
  songTitle: { fontSize: 14, fontWeight: "700" },
  songSub: { fontSize: 12, marginTop: 2 },
  durText: { fontSize: 12, fontVariant: ["tabular-nums"], marginHorizontal: 2 },
  moreBtn: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  emptySongsBox: {
    flex: 1,
    minHeight: 280,
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
    paddingBottom: 40,
  },
  grid2: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 8 },
  plCard: { padding: 10, borderRadius: 15, borderWidth: StyleSheet.hairlineWidth },
  plImg: { borderRadius: 12, marginBottom: 8 },
  albumImg: { borderRadius: 14, marginBottom: 6 },
  createCard: {
    width: "48.1%",
    minHeight: 175,
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  plusCircle: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  artistCard: { width: "48.1%", alignItems: "center", paddingVertical: 6 },
  artistImg: { width: 112, height: 112, borderRadius: 56, marginBottom: 8 },
  cardTitle: { fontSize: 13, fontWeight: "700" },
  cardSub: { fontSize: 12, marginTop: 2, fontVariant: ["tabular-nums"] },
  emptyBox: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 28,
    paddingBottom: 40,
    gap: 10,
  },
  emptyTitle: { fontSize: 17, fontWeight: "800", textAlign: "center" },
  emptySub: { fontSize: 13, textAlign: "center", lineHeight: 19 },
  primaryPill: { marginTop: 8, paddingHorizontal: 24, paddingVertical: 11, borderRadius: 999 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.58)",
    justifyContent: "center",
    padding: 20,
  },
  modalCard: { borderRadius: 20, borderWidth: 1, padding: 18, gap: 10 },
  modalTitle: { fontSize: 17, fontWeight: "800", marginBottom: 4 },
  modalInput: { height: 44, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, fontSize: 14 },
});
