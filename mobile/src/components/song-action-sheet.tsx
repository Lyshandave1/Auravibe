import React, { useEffect, useRef, useState } from "react";
import { Animated, BackHandler, Easing, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useAppTheme } from "@/context/theme-context";
import { useAppSheet } from "@/context/sheet-context";
import { usePlayer } from "@/context/player-context";
import { useData } from "@/context/data-context";
import { useAuth } from "@/context/auth-context";
import { useOffline } from "@/context/offline-context";
import { Tap } from "@/components/tap";
import { resolveUrl } from "@/lib/api";
import { registerSongSheetListener, SongSheetPayload } from "@/lib/song-sheet-bus";

/**
 * Lightweight GPU-composited leaf overlay for song 3-dot options.
 * Opening this sheet causes ZERO re-renders of PlayerProvider or any screen.
 */
export function SongActionSheet() {
  const { colors } = useAppTheme();
  const { showSheet } = useAppSheet();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, signInWithGoogle } = useAuth();
  const { addToQueue } = usePlayer();
  const { favoriteIds, toggleFavorite, playlists, addSongToPlaylist, removeSongFromPlaylist } = useData();
  const { downloadedIds, downloadingMap, downloadSong, removeDownload } = useOffline();

  const [payload, setPayload] = useState<SongSheetPayload>(null);
  const actionSong = payload?.song || null;
  const sheetOpts = payload?.options;
  const slideY = useRef(new Animated.Value(260)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    registerSongSheetListener((next) => setPayload(next));
    return () => {
      registerSongSheetListener(null);
    };
  }, []);

  useEffect(() => {
    if (!actionSong) return;
    slideY.setValue(240);
    backdropOpacity.setValue(0);
    Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 1,
        duration: 140,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(slideY, {
        toValue: 0,
        duration: 180,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();

    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      dismissSmooth();
      return true;
    });
    return () => sub.remove();
  }, [actionSong]);

  const dismissSmooth = () => {
    Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 0,
        duration: 110,
        useNativeDriver: true,
      }),
      Animated.timing(slideY, {
        toValue: 240,
        duration: 130,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start(() => setPayload(null));
  };

  if (!actionSong) return null;

  const isFav = favoriteIds.has(String(actionSong.id));
  const songIdStr = String(actionSong.id);
  const isDownloaded = downloadedIds.has(songIdStr);
  const dlProgress = downloadingMap[songIdStr];
  const isDownloading = typeof dlProgress === "number";
  const cover = resolveUrl(actionSong.coverUrl);

  const handleToggleFav = () => {
    const song = actionSong;
    setPayload(null);
    if (!user) {
      requestAnimationFrame(() => {
        showSheet({
          title: "Sign in required",
          subtitle: "Sign in to save songs to your Favorites.",
          actions: [
            {
              label: "Continue with Google",
              icon: "logo-google",
              tone: "accent",
              onPress: async () => {
                const res = await signInWithGoogle();
                if (res.ok) toggleFavorite(song);
              },
            },
          ],
        });
      });
      return;
    }
    toggleFavorite(song);
  };

  return (
    <View style={styles.overlayRoot} pointerEvents="box-none">
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          styles.backdrop,
          { opacity: backdropOpacity },
        ]}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={dismissSmooth} />
      </Animated.View>

      <Animated.View
        style={[
          styles.sheet,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
            paddingBottom: Math.max(24, insets.bottom + 14),
            transform: [{ translateY: slideY }],
          },
        ]}
      >
        <View style={[styles.handle, { backgroundColor: colors.muted }]} />

        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          {cover ? (
            <Image source={{ uri: cover }} style={[styles.art, { backgroundColor: colors.surfaceAlt }]} contentFit="cover" cachePolicy="memory-disk" transition={0} />
          ) : (
            <View style={[styles.art, { backgroundColor: colors.surfaceAlt }]} />
          )}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={[styles.title, { color: colors.fg }]}>
              {actionSong.title}
            </Text>
            <Text numberOfLines={1} style={[styles.sub, { color: colors.muted }]}>
              {actionSong.artist}
            </Text>
          </View>
        </View>

        <View style={styles.actions}>
          <Tap
            activeScale={1}
            onPress={() => {
              addToQueue(actionSong, true);
              setPayload(null);
            }}
            style={styles.row}
          >
            <View style={styles.iconWrap}>
              <Ionicons name="play-skip-forward" size={19} color={colors.fg} />
            </View>
            <Text style={[styles.rowLabel, { color: colors.fg }]}>Play Next</Text>
          </Tap>

          <Tap
            activeScale={1}
            onPress={() => {
              addToQueue(actionSong, false);
              setPayload(null);
            }}
            style={styles.row}
          >
            <View style={styles.iconWrap}>
              <Ionicons name="list" size={19} color={colors.fg} />
            </View>
            <Text style={[styles.rowLabel, { color: colors.fg }]}>Add to Queue</Text>
          </Tap>

          <Tap activeScale={1} onPress={handleToggleFav} style={styles.row}>
            <View style={styles.iconWrap}>
              <Ionicons
                name={isFav ? "star" : "star-outline"}
                size={19}
                color={colors.accent}
              />
            </View>
            <Text style={[styles.rowLabel, { color: colors.fg }]}>
              {isFav ? "Remove from Favorites" : "Add to Favorites"}
            </Text>
          </Tap>

          <Tap
            activeScale={1}
            disabled={isDownloading}
            onPress={() => {
              const s = actionSong;
              setPayload(null);
              if (isDownloaded) {
                void removeDownload(String(s.id));
              } else {
                void downloadSong(s, true);
              }
            }}
            style={styles.row}
          >
            <View style={styles.iconWrap}>
              <Ionicons
                name={isDownloaded ? "cloud-done" : "cloud-download-outline"}
                size={19}
                color={isDownloaded ? colors.accent : colors.fg}
              />
            </View>
            <Text style={[styles.rowLabel, { color: colors.fg }]}>
              {isDownloading
                ? "Downloading..."
                : isDownloaded
                  ? "Remove Download"
                  : "Download for Offline"}
            </Text>
          </Tap>

          <Tap
            activeScale={1}
            onPress={() => {
              const name = actionSong.artist;
              setPayload(null);
              router.push({ pathname: "/artist/[name]", params: { name } });
            }}
            style={styles.row}
          >
            <View style={styles.iconWrap}>
              <Ionicons name="person-outline" size={19} color={colors.fg} />
            </View>
            <Text style={[styles.rowLabel, { color: colors.fg }]}>
              Go to Artist ({actionSong.artist})
            </Text>
          </Tap>

          <Tap
            activeScale={1}
            onPress={() => {
              const s = actionSong;
              setPayload(null);
              Share.share({
                message: `Listen to "${s.title}" by ${s.artist} on Auravibe!`,
              }).catch(() => {});
            }}
            style={styles.row}
          >
            <View style={styles.iconWrap}>
              <Ionicons name="share-social-outline" size={19} color={colors.fg} />
            </View>
            <Text style={[styles.rowLabel, { color: colors.fg }]}>Share Song</Text>
          </Tap>

          {sheetOpts?.playlistId && (
            <Tap
              activeScale={1}
              onPress={async () => {
                const pid = sheetOpts.playlistId!;
                const sid = String(actionSong.id);
                setPayload(null);
                await removeSongFromPlaylist(pid, sid);
              }}
              style={styles.row}
            >
              <View style={styles.iconWrap}>
                <Ionicons name="trash-outline" size={19} color={colors.danger} />
              </View>
              <Text style={[styles.rowLabel, { color: colors.danger }]}>
                Remove from {sheetOpts.playlistName ? `"${sheetOpts.playlistName}"` : "Playlist"}
              </Text>
            </Tap>
          )}

          {playlists.filter((p) => String(p.id) !== String(sheetOpts?.playlistId || "")).length > 0 && (
            <View style={[styles.plSection, { borderTopColor: colors.border }]}>
              <Text style={{ color: colors.muted, fontSize: 11, fontWeight: "700", marginBottom: 8 }}>
                ADD TO PLAYLIST
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {playlists
                  .filter((p) => String(p.id) !== String(sheetOpts?.playlistId || ""))
                  .map((pl) => {
                    const targetTitleKey = `${(actionSong.title || "").toLowerCase().trim()}::${(actionSong.artist || "").toLowerCase().trim()}`;
                    const matchedSong = (pl.songs || []).find(
                      (ps) =>
                        String(ps.id) === songIdStr ||
                        `${(ps.title || "").toLowerCase().trim()}::${(ps.artist || "").toLowerCase().trim()}` ===
                          targetTitleKey
                    );
                    const inPl = Boolean(matchedSong);
                    return (
                      <Tap
                        key={pl.id}
                        activeScale={1}
                        onPress={() => {
                          if (inPl) {
                            void removeSongFromPlaylist(pl.id, String(matchedSong?.id || actionSong.id));
                          } else {
                            void addSongToPlaylist(pl.id, actionSong);
                          }
                        }}
                        style={[
                          styles.plChip,
                          {
                            backgroundColor: inPl ? colors.accentSoft : colors.bg,
                            borderColor: inPl ? colors.accent : colors.border,
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 5,
                          },
                        ]}
                      >
                        <Ionicons
                          name={inPl ? "checkmark" : "add"}
                          size={13}
                          color={inPl ? colors.accent : colors.fg}
                        />
                        <Text
                          style={{
                            color: inPl ? colors.accent : colors.fg,
                            fontSize: 12,
                            fontWeight: inPl ? "700" : "600",
                          }}
                        >
                          {pl.name}
                        </Text>
                      </Tap>
                    );
                  })}
              </ScrollView>
            </View>
          )}
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlayRoot: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 990,
    elevation: 36,
    justifyContent: "flex-end",
  },
  backdrop: {
    backgroundColor: "rgba(0,0,0,0.56)",
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 18,
    paddingTop: 10,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    opacity: 0.32,
    alignSelf: "center",
    marginBottom: 12,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingBottom: 12,
    marginBottom: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  art: { width: 44, height: 44, borderRadius: 8 },
  title: { fontSize: 15, fontWeight: "700" },
  sub: { fontSize: 12, marginTop: 2 },
  actions: { paddingVertical: 4 },
  row: {
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 2,
  },
  iconWrap: {
    width: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  rowLabel: { fontSize: 14, fontWeight: "600" },
  plSection: {
    marginTop: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  plChip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
});
