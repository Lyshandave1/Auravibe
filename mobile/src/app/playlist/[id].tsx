import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Keyboard,
  Modal,
  Platform,
  Pressable as RNPressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { api, formatDuration, resolveUrl } from "@/lib/api";
import { getMemCache, readCache, writeCache } from "@/lib/cache";
import { useAppTheme } from "@/context/theme-context";
import { useAppSheet } from "@/context/sheet-context";
import { useData } from "@/context/data-context";
import { useOffline } from "@/context/offline-context";
import { prewarmTracks, usePlayer } from "@/context/player-context";
import { PlayingBars } from "@/components/playing-bars";
import { MiniPlayer } from "@/components/mini-player";
import { Tap as Pressable } from "@/components/tap";
import { FeedData, Song } from "@/types/api";

const SuggestSongRow = React.memo(function SuggestSongRow({
  song,
  inPl,
  showDivider,
  fgColor,
  mutedColor,
  accentColor,
  surfaceColor,
  surfaceAltColor,
  borderColor,
  onToggle,
}: {
  song: Song;
  inPl: boolean;
  showDivider: boolean;
  fgColor: string;
  mutedColor: string;
  accentColor: string;
  surfaceColor: string;
  surfaceAltColor: string;
  borderColor: string;
  onToggle: (song: Song, inPl: boolean) => void;
}) {
  const sCover = resolveUrl(song.coverUrl);
  return (
    <View>
      <View style={styles.suggestRow}>
        {sCover ? (
          <Image
            source={{ uri: sCover }}
            style={[styles.art, { backgroundColor: surfaceAltColor }]}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={0}
          />
        ) : (
          <View style={[styles.art, { backgroundColor: surfaceAltColor }]} />
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={[styles.songTitle, { color: fgColor }]}>
            {song.title}
          </Text>
          <Text numberOfLines={1} style={[styles.songSub, { color: mutedColor }]}>
            {song.artist}
            {song.album ? ` · ${song.album}` : ""}
          </Text>
        </View>
        <Pressable
          onPress={() => onToggle(song, inPl)}
          hitSlop={10}
          activeOpacity={0.55}
          style={[
            styles.addBtn,
            {
              backgroundColor: inPl ? accentColor : surfaceColor,
              borderColor: inPl ? accentColor : borderColor,
            },
          ]}
        >
          <Ionicons
            name={inPl ? "checkmark" : "add"}
            size={17}
            color={inPl ? "#ffffff" : fgColor}
          />
        </Pressable>
      </View>
      {showDivider && <View style={[styles.rowDivider, { backgroundColor: borderColor }]} />}
    </View>
  );
});

export default function PlaylistDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors, mode } = useAppTheme();
  const { showSheet } = useAppSheet();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const {
    playlists,
    favorites,
    history,
    addSongToPlaylist,
    removeSongFromPlaylist,
    renamePlaylist,
    deletePlaylist,
  } = useData();
  const { downloadedIds, downloadingMap, downloadPlaylist, removePlaylistDownloads } = useOffline();
  const { currentSong, isPlaying, playSong, togglePlayPause, openActionSheet, addToQueue } = usePlayer();

  const playlist = playlists.find((p) => String(p.id) === String(id));
  const plSongs = playlist?.songs || [];

  useEffect(() => {
    if (plSongs.length > 0) prewarmTracks(plSongs, 8);
  }, [playlist?.id, plSongs.length]);

  const [addQuery, setAddQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Song[]>([]);
  const [searchSettled, setSearchSettled] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [feedSongs, setFeedSongs] = useState<Song[]>(() => {
    const f = getMemCache<FeedData>("home_feed");
    return [...(f?.popular || []), ...(f?.recommended || []), ...(f?.new_releases || [])];
  });
  const [extraSuggestions, setExtraSuggestions] = useState<Song[]>([]);
  const refillCursorRef = useRef(0);
  const refillingRef = useRef(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const searchSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const bodyPadYRef = useRef(0);
  const addSectionYRef = useRef(0);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastResultsRef = useRef<Song[]>([]);

  useEffect(() => {
    const showEvt = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvt = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const s1 = Keyboard.addListener(showEvt, (e) => {
      setKeyboardHeight(e.endCoordinates?.height || 0);
    });
    const s2 = Keyboard.addListener(hideEvt, () => {
      setKeyboardHeight(0);
    });
    return () => {
      s1.remove();
      s2.remove();
    };
  }, []);

  // Hydrate real suggested songs from cache or live feed so "Add Songs" is always populated immediately!
  useEffect(() => {
    if (feedSongs.length > 0) return;
    let cancelled = false;
    readCache<FeedData>("home_feed").then((cached) => {
      if (!cancelled && cached) {
        setFeedSongs([
          ...(cached.popular || []),
          ...(cached.recommended || []),
          ...(cached.new_releases || []),
        ]);
      }
    });
    api
      .get<FeedData>("/content/feed", { timeout: 8000 })
      .then((res) => {
        if (!cancelled && res.data) {
          setFeedSongs([
            ...(res.data.popular || []),
            ...(res.data.recommended || []),
            ...(res.data.new_releases || []),
          ]);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [feedSongs.length]);

  const suggestedSongs = useMemo(() => {
    const seenId = new Set<string>();
    const seenKey = new Set<string>();
    const out: Song[] = [];
    const pool = [
      ...feedSongs,
      ...extraSuggestions,
      ...favorites,
      ...history.map((h) => h.song).filter(Boolean),
    ];
    for (const s of pool) {
      if (!s?.id) continue;
      const idKey = String(s.id);
      const nameKey = `${(s.title || "").trim().toLowerCase()}::${(s.artist || "").trim().toLowerCase()}`;
      if (seenId.has(idKey) || seenKey.has(nameKey)) continue;
      seenId.add(idKey);
      seenKey.add(nameKey);
      out.push(s);
    }
    return out;
  }, [feedSongs, extraSuggestions, favorites, history]);

  const suggestedRef = useRef<Song[]>(suggestedSongs);
  suggestedRef.current = suggestedSongs;
  const plSongsRef = useRef<Song[]>(plSongs);
  plSongsRef.current = plSongs;

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const clean = addQuery.trim();
    if (!clean) {
      abortRef.current?.abort();
      searchSeqRef.current += 1;
      setSearchResults([]);
      lastResultsRef.current = [];
      setSearchSettled(false);
      return;
    }

    const qLower = clean.toLowerCase();
    const cacheKey = `search_v1_${qLower}`;
    const memHit = getMemCache<{ songs: Song[] }>(cacheKey);
    const mySeq = ++searchSeqRef.current;
    let liveResolved = false;

    if (memHit?.songs?.length) {
      setSearchResults(memHit.songs);
      lastResultsRef.current = memHit.songs;
      setSearchSettled(true);
    } else {
      setSearchSettled(false);
      // 0ms instant local match across cached songs + previous search results (never blanks out mid-typing)
      const localPool = [...lastResultsRef.current, ...suggestedRef.current, ...plSongsRef.current];
      const seen = new Set<string>();
      const localMatches: Song[] = [];
      for (const s of localPool) {
        if (!s?.id || seen.has(String(s.id))) continue;
        if (
          s.title.toLowerCase().includes(qLower) ||
          s.artist.toLowerCase().includes(qLower) ||
          (s.album || "").toLowerCase().includes(qLower)
        ) {
          seen.add(String(s.id));
          localMatches.push(s);
        }
      }
      if (localMatches.length > 0) {
        setSearchResults(localMatches);
      }

      // Fast persistent AsyncStorage cache check (~5ms), never overwrites a faster live API response
      readCache<{ songs: Song[] }>(cacheKey).then((diskHit) => {
        if (liveResolved || mySeq !== searchSeqRef.current) return;
        if (diskHit?.songs?.length) {
          setSearchResults(diskHit.songs);
          lastResultsRef.current = diskHit.songs;
          setSearchSettled(true);
        }
      });
    }

    const timer = setTimeout(async () => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await api.get<{ songs?: Song[]; artists?: any[] }>("/music/search", {
          params: { q: clean, limit: 20 },
          signal: controller.signal,
        });
        if (mySeq !== searchSeqRef.current) return;
        liveResolved = true;
        const rawSongs = Array.isArray(res.data?.songs) ? res.data.songs : [];
        const seenIds = new Set<string>();
        const uniqueSongs = rawSongs.filter((s) => {
          if (!s?.id) return false;
          const k = String(s.id);
          if (seenIds.has(k)) return false;
          seenIds.add(k);
          return true;
        });
        const ranked = [...uniqueSongs].sort((a, b) => {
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
        lastResultsRef.current = ranked;
        setSearchSettled(true);
        writeCache(cacheKey, { songs: ranked, artists: res.data?.artists || [] });
        if (ranked.length > 0) prewarmTracks(ranked, 4);
      } catch {
        if (mySeq !== searchSeqRef.current || controller.signal.aborted) return;
        liveResolved = true;
        setSearchSettled(true);
      }
    }, 100);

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

  const handleSharePlaylist = useCallback(() => {
    if (!playlist) return;
    Share.share({
      message: `Check out my playlist "${playlist.name}" on Auravibe: https://auravibe-app.vercel.app/playlist/${encodeURIComponent(playlist.id)}`,
    }).catch(() => {});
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
          onPress: handleSharePlaylist,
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
      ? resolveUrl(playlist?.coverUrl || playlist?.cover_url || plSongs[0]?.coverUrl, "full")
      : "";
  const plSongIds = useMemo(() => new Set(plSongs.map((s) => String(s.id))), [plSongs]);
  const plSongKeys = useMemo(
    () =>
      new Set(
        plSongs.map(
          (s) => `${(s.title || "").trim().toLowerCase()}::${(s.artist || "").trim().toLowerCase()}`
        )
      ),
    [plSongs]
  );

  const handleToggleSuggestSong = useCallback(
    (song: Song, inPl: boolean) => {
      if (!playlist) return;
      if (inPl) removeSongFromPlaylist(playlist.id, String(song.id));
      else addSongToPlaylist(playlist.id, song);
    },
    [playlist, addSongToPlaylist, removeSongFromPlaylist]
  );

  const allDownloaded =
    plSongs.length > 0 && plSongs.every((s) => downloadedIds.has(String(s.id)));
  const isDownloadingAny = plSongs.some((s) => typeof downloadingMap[String(s.id)] === "number");

  // Luxury 60fps GPU download animations:
  // 1. Smooth orbital ring rotation
  // 2. Soft expanding violet sonar pulse halo
  // 3. Gentle downward floating arrow ("flowing into device")
  // 4. Crisp Apple-style spring pop when all songs finish downloading
  const dlSpinAnim = useRef(new Animated.Value(0)).current;
  const dlPulseAnim = useRef(new Animated.Value(0)).current;
  const dlArrowAnim = useRef(new Animated.Value(0)).current;
  const dlPopAnim = useRef(new Animated.Value(1)).current;
  const prevAllDownloadedRef = useRef(allDownloaded);

  useEffect(() => {
    if (allDownloaded && !prevAllDownloadedRef.current) {
      dlPopAnim.setValue(0.72);
      Animated.spring(dlPopAnim, {
        toValue: 1,
        friction: 5,
        tension: 180,
        useNativeDriver: true,
      }).start();
    }
    prevAllDownloadedRef.current = allDownloaded;
  }, [allDownloaded, dlPopAnim]);

  useEffect(() => {
    if (!isDownloadingAny || allDownloaded) {
      dlSpinAnim.stopAnimation();
      dlPulseAnim.stopAnimation();
      dlArrowAnim.stopAnimation();
      dlSpinAnim.setValue(0);
      dlPulseAnim.setValue(0);
      dlArrowAnim.setValue(0);
      return;
    }
    const spinLoop = Animated.loop(
      Animated.timing(dlSpinAnim, {
        toValue: 1,
        duration: 900,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    const pulseLoop = Animated.loop(
      Animated.timing(dlPulseAnim, {
        toValue: 1,
        duration: 1450,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      })
    );
    const arrowLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(dlArrowAnim, {
          toValue: 1,
          duration: 550,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(dlArrowAnim, {
          toValue: 0,
          duration: 550,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );
    spinLoop.start();
    pulseLoop.start();
    arrowLoop.start();
    return () => {
      spinLoop.stop();
      pulseLoop.stop();
      arrowLoop.stop();
      dlSpinAnim.setValue(0);
      dlPulseAnim.setValue(0);
      dlArrowAnim.setValue(0);
    };
  }, [isDownloadingAny, allDownloaded, dlSpinAnim, dlPulseAnim, dlArrowAnim]);

  const totalDurationLabel = useMemo(() => {
    const totalSec = plSongs.reduce((acc, s) => acc + (Number(s.duration) || 0), 0);
    if (totalSec <= 0) return "";
    const mins = Math.max(1, Math.round(totalSec / 60));
    if (mins >= 60) {
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      return m > 0 ? `${h} hr ${m} min` : `${h} hr`;
    }
    return `${mins} min`;
  }, [plSongs]);

  // Filter out songs already in the playlist from default recommendations (with stable keys so siblings never blink)
  const availableSuggestions = useMemo(() => {
    return suggestedSongs.filter((s) => {
      if (plSongIds.has(String(s.id))) return false;
      const k = `${(s.title || "").trim().toLowerCase()}::${(s.artist || "").trim().toLowerCase()}`;
      return !plSongKeys.has(k);
    });
  }, [suggestedSongs, plSongIds, plSongKeys]);

  // Auto-refill recommendation pool silently whenever remaining suggestions drop below 10
  useEffect(() => {
    if (addQuery.trim().length > 0) return;
    if (availableSuggestions.length >= 10 || refillingRef.current) return;

    const artistSeeds = Array.from(
      new Set(
        plSongs
          .map((s) => (s.artist || "").split(",")[0].trim())
          .filter(Boolean)
      )
    );
    const fallbackSeeds = ["Pop", "OPM", "R&B", "Indie", "Chill", "Acoustic", "Hip-Hop"];
    const seeds = [...artistSeeds, ...fallbackSeeds];
    const seed = seeds[refillCursorRef.current % seeds.length];
    if (!seed) return;

    refillCursorRef.current += 1;
    refillingRef.current = true;
    api
      .get<{ songs?: Song[] }>("/music/search", { params: { q: seed, limit: 20 } })
      .then((res) => {
        const fetched = Array.isArray(res.data?.songs) ? res.data.songs : [];
        if (fetched.length > 0) {
          setExtraSuggestions((prev) => [...prev, ...fetched]);
        }
      })
      .catch(() => {})
      .finally(() => {
        refillingRef.current = false;
      });
  }, [availableSuggestions.length, addQuery, plSongs]);

  const discoveryList = useMemo(() => {
    if (addQuery.trim().length > 0) return searchResults;
    return availableSuggestions.slice(0, 12);
  }, [addQuery, searchResults, availableSuggestions]);

  const glassBtnBg =
    mode === "dark" ? "rgba(255,255,255,0.1)" : "rgba(15,23,42,0.07)";

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingBottom:
            keyboardHeight > 0
              ? keyboardHeight + 24
              : insets.bottom + (currentSong ? 84 : 24),
        }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        overScrollMode="never"
        showsVerticalScrollIndicator={false}
      >
        {/* Apple Music Ambient Hero Header */}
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
              onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/library"))}
              hitSlop={10}
              activeOpacity={0.55}
              style={[styles.topCircleBtn, { backgroundColor: glassBtnBg }]}
            >
              <Ionicons name="chevron-back" size={20} color={colors.fg} style={{ marginRight: 1 }} />
            </Pressable>

            <Pressable
              onPress={handlePlaylistOptions}
              hitSlop={10}
              activeOpacity={0.55}
              style={[styles.topCircleBtn, { backgroundColor: glassBtnBg }]}
            >
              <Ionicons name="ellipsis-horizontal" size={18} color={colors.fg} />
            </Pressable>
          </View>

          {/* Centered Big Cover Art */}
          <View style={styles.heroCenter}>
            <View
              style={[
                styles.coverShadow,
                {
                  shadowColor: "#000",
                  elevation: mode === "dark" ? 14 : 8,
                },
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
                <View
                  style={[
                    styles.cover,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                      borderWidth: 1,
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 8,
                    },
                  ]}
                >
                  <Ionicons name="musical-notes-outline" size={48} color={colors.muted} />
                </View>
              )}
            </View>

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
              {totalDurationLabel ? ` · ${totalDurationLabel}` : ""}
            </Text>
          </View>

          {/* Centered Symmetric 3-Icon Controls: Download · Play (Dead-Center) · Shuffle */}
          <View style={styles.controlsRow}>
            <Pressable
              disabled={plSongs.length === 0 || isDownloadingAny}
              onPress={() => {
                if (!plSongs.length) return;
                if (allDownloaded) {
                  showSheet({
                    title: "Remove Downloads",
                    subtitle: `Remove ${plSongs.length} downloaded ${plSongs.length === 1 ? "song" : "songs"} from offline storage?`,
                    actions: [
                      {
                        label: "Remove Downloads",
                        icon: "trash-outline",
                        tone: "destructive",
                        onPress: () => {
                          void removePlaylistDownloads(plSongs);
                        },
                      },
                    ],
                  });
                } else {
                  void downloadPlaylist(plSongs);
                }
              }}
              hitSlop={10}
              activeOpacity={0.6}
              accessibilityLabel={allDownloaded ? "Downloaded" : "Download Playlist"}
              style={[
                styles.secondaryCircleBtn,
                {
                  backgroundColor: allDownloaded
                    ? "rgba(132, 103, 242, 0.16)"
                    : colors.surface,
                  borderColor: allDownloaded
                    ? colors.accent
                    : isDownloadingAny
                      ? "rgba(132, 103, 242, 0.25)"
                      : colors.border,
                  opacity: plSongs.length === 0 ? 0.45 : 1,
                  position: "relative",
                },
              ]}
            >
              {isDownloadingAny && !allDownloaded && (
                <>
                  <Animated.View
                    pointerEvents="none"
                    style={[
                      styles.dlSonarHalo,
                      {
                        borderColor: colors.accent,
                        opacity: dlPulseAnim.interpolate({
                          inputRange: [0, 0.7, 1],
                          outputRange: [0.55, 0.18, 0],
                        }),
                        transform: [
                          {
                            scale: dlPulseAnim.interpolate({
                              inputRange: [0, 1],
                              outputRange: [1, 1.38],
                            }),
                          },
                        ],
                      },
                    ]}
                  />
                  <Animated.View
                    pointerEvents="none"
                    style={[
                      styles.dlRingOverlay,
                      {
                        borderTopColor: colors.accent,
                        borderRightColor: colors.accent,
                        transform: [
                          {
                            rotate: dlSpinAnim.interpolate({
                              inputRange: [0, 1],
                              outputRange: ["0deg", "360deg"],
                            }),
                          },
                        ],
                      },
                    ]}
                  />
                </>
              )}
              <Animated.View
                style={{
                  transform: [
                    { scale: dlPopAnim },
                    {
                      translateY:
                        isDownloadingAny && !allDownloaded
                          ? dlArrowAnim.interpolate({
                              inputRange: [0, 1],
                              outputRange: [-2.2, 2.2],
                            })
                          : 0,
                    },
                  ],
                }}
              >
                <Ionicons
                  name={allDownloaded ? "cloud-done" : "cloud-download-outline"}
                  size={allDownloaded ? 21 : 20}
                  color={allDownloaded || isDownloadingAny ? colors.accent : colors.fg}
                />
              </Animated.View>
            </Pressable>

            <Pressable
              disabled={plSongs.length === 0}
              onPress={() => {
                if (!plSongs.length) return;
                if (isPlayingThisPlaylist) togglePlayPause();
                else playSong(plSongs[0], plSongs);
              }}
              hitSlop={8}
              activeOpacity={0.75}
              accessibilityLabel={isPlayingThisPlaylist && isPlaying ? "Pause" : "Play"}
              style={[
                styles.playCircleBtn,
                {
                  backgroundColor: colors.accent,
                  opacity: plSongs.length === 0 ? 0.45 : 1,
                },
              ]}
            >
              <Ionicons
                name={isPlayingThisPlaylist && isPlaying ? "pause" : "play"}
                size={25}
                color="#ffffff"
                style={!(isPlayingThisPlaylist && isPlaying) ? { marginLeft: 3 } : undefined}
              />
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
              hitSlop={10}
              activeOpacity={0.6}
              accessibilityLabel="Shuffle"
              style={[
                styles.secondaryCircleBtn,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  opacity: plSongs.length === 0 ? 0.45 : 1,
                },
              ]}
            >
              <Ionicons name="shuffle" size={19} color={colors.fg} />
            </Pressable>
          </View>
        </View>

        <View
          style={styles.bodyPad}
          onLayout={(e) => {
            bodyPadYRef.current = e.nativeEvent.layout.y;
          }}
        >
          {/* Apple Music Clean Tracklist (No Track Numbers, Inset Separators) */}
          {plSongs.length > 0 ? (
            <View style={{ marginBottom: 24 }}>
              {plSongs.map((song, idx) => {
                const sCover = resolveUrl(song.coverUrl);
                const isCurrent = Boolean(currentSong && String(currentSong.id) === String(song.id));
                return (
                  <View key={String(song.id)}>
                    <Pressable
                      onPress={() => {
                        if (isCurrent) togglePlayPause();
                        else playSong(song, plSongs);
                      }}
                      style={styles.trackRow}
                    >
                      <View style={styles.artWrap}>
                        {sCover ? (
                          <Image
                            source={{ uri: sCover }}
                            style={[styles.art, { backgroundColor: colors.surfaceAlt }]}
                            contentFit="cover"
                            cachePolicy="memory-disk"
                            transition={0}
                          />
                        ) : (
                          <View style={[styles.art, { backgroundColor: colors.surfaceAlt }]} />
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
                          style={[styles.songTitle, { color: isCurrent ? colors.accent : colors.fg }]}
                        >
                          {song.title}
                        </Text>
                        <Text numberOfLines={1} style={[styles.songSub, { color: colors.muted }]}>
                          {song.artist}
                        </Text>
                      </View>
                      {typeof downloadingMap[String(song.id)] === "number" ? (
                        <Ionicons
                          name="cloud-download-outline"
                          size={14}
                          color={colors.muted}
                          style={{ marginRight: 2, opacity: 0.7 }}
                        />
                      ) : downloadedIds.has(String(song.id)) ? (
                        <Ionicons
                          name="cloud-done"
                          size={14}
                          color={colors.accent}
                          style={{ marginRight: 2 }}
                        />
                      ) : null}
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
                    {idx < plSongs.length - 1 && (
                      <View style={[styles.rowDivider, { backgroundColor: colors.border }]} />
                    )}
                  </View>
                );
              })}
            </View>
          ) : (
            <View style={styles.emptyBox}>
              <Ionicons name="musical-notes-outline" size={30} color={colors.muted} />
              <Text style={[styles.emptyTitle, { color: colors.fg }]}>No songs yet</Text>
              <Text style={[styles.emptySub, { color: colors.muted }]}>
                Search below or tap + on any recommendation to add songs.
              </Text>
            </View>
          )}

          {/* Clean Add Songs / Recommendations Section */}
          <View
            style={styles.addSection}
            onLayout={(e) => {
              addSectionYRef.current = e.nativeEvent.layout.y;
            }}
          >
            <Text style={[styles.addTitle, { color: colors.fg }]}>Add Songs</Text>
            <Text style={[styles.addSub, { color: colors.muted }]}>
              Search tracks or pick from recommendations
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
                onFocus={() => {
                  if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
                  focusTimerRef.current = setTimeout(() => {
                    const targetY = bodyPadYRef.current + addSectionYRef.current;
                    if (targetY > 0) {
                      scrollRef.current?.scrollTo({
                        y: Math.max(0, targetY - insets.top - 12),
                        animated: true,
                      });
                    }
                  }, 120);
                }}
                onSubmitEditing={() => Keyboard.dismiss()}
                placeholder="Search songs or artists..."
                placeholderTextColor={colors.muted}
                returnKeyType="search"
                style={[styles.searchInput, { color: colors.fg }]}
              />
              {addQuery.length > 0 ? (
                <Pressable onPress={() => setAddQuery("")} hitSlop={8}>
                  <Ionicons name="close-circle" size={16} color={colors.muted} />
                </Pressable>
              ) : null}
            </View>

            <View style={{ minHeight: keyboardHeight > 0 || addQuery.trim().length > 0 ? 320 : 0 }}>
              {discoveryList.map((song, idx) => (
                <SuggestSongRow
                  key={String(song.id)}
                  song={song}
                  inPl={plSongIds.has(String(song.id))}
                  showDivider={idx < discoveryList.length - 1}
                  fgColor={colors.fg}
                  mutedColor={colors.muted}
                  accentColor={colors.accent}
                  surfaceColor={colors.surface}
                  surfaceAltColor={colors.surfaceAlt}
                  borderColor={colors.border}
                  onToggle={handleToggleSuggestSong}
                />
              ))}
              {discoveryList.length === 0 && searchSettled && addQuery.trim().length > 0 && (
                <Text style={{ color: colors.muted, fontSize: 13, textAlign: "center", marginTop: 14 }}>
                  No songs found for &ldquo;{addQuery}&rdquo;.
                </Text>
              )}
            </View>
          </View>
        </View>
      </ScrollView>

      <MiniPlayer docked />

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
                <Image
                  source={{ uri: cover }}
                  style={[styles.modalCover, { backgroundColor: colors.surfaceAlt }]}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                  transition={0}
                />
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
  heroWrap: {
    position: "relative",
    paddingHorizontal: 16,
    paddingBottom: 18,
    overflow: "hidden",
  },
  heroBgBlur: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    transform: [{ scale: 1.15 }],
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 18,
  },
  topRightRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  topCircleBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  heroCenter: {
    alignItems: "center",
    paddingHorizontal: 16,
  },
  coverShadow: {
    borderRadius: 14,
    shadowOpacity: 0.42,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    marginBottom: 16,
  },
  cover: {
    width: 204,
    height: 204,
    borderRadius: 14,
  },
  title: {
    fontSize: 24,
    fontWeight: "800",
    textAlign: "center",
    letterSpacing: -0.3,
  },
  desc: {
    fontSize: 13,
    textAlign: "center",
    marginTop: 4,
    lineHeight: 18,
  },
  meta: {
    fontSize: 12.5,
    fontWeight: "600",
    marginTop: 5,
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
  dlRingOverlay: {
    position: "absolute",
    top: -1,
    left: -1,
    right: -1,
    bottom: -1,
    borderRadius: 23,
    borderWidth: 2.2,
    borderBottomColor: "transparent",
    borderLeftColor: "transparent",
  },
  dlSonarHalo: {
    position: "absolute",
    top: -1,
    left: -1,
    right: -1,
    bottom: -1,
    borderRadius: 23,
    borderWidth: 1.5,
  },
  bodyPad: {
    paddingHorizontal: 16,
  },
  emptyBox: {
    paddingTop: 28,
    paddingBottom: 22,
    paddingHorizontal: 20,
    alignItems: "center",
    gap: 6,
    marginBottom: 14,
  },
  emptyTitle: { fontSize: 16, fontWeight: "800" },
  emptySub: { fontSize: 12.5, textAlign: "center", lineHeight: 18 },
  trackRow: {
    height: 62,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 6,
  },
  artWrap: {
    position: "relative",
    width: 48,
    height: 48,
    borderRadius: 9,
    overflow: "hidden",
  },
  art: { width: 48, height: 48, borderRadius: 9 },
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
  songTitle: { fontSize: 14, fontWeight: "700" },
  songSub: { fontSize: 12.5, marginTop: 2 },
  durText: { fontSize: 12, fontVariant: ["tabular-nums"], marginHorizontal: 2 },
  moreBtn: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 60,
  },
  addSection: { paddingTop: 10 },
  addTitle: { fontSize: 17, fontWeight: "800" },
  addSub: { fontSize: 12.5, marginTop: 3, marginBottom: 12 },
  searchWrap: {
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 10,
  },
  searchInput: { flex: 1, fontSize: 13.5, paddingVertical: 0 },
  suggestRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 8,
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
