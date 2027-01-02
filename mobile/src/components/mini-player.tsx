import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Keyboard,
  PanResponder,
  Platform,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppTheme } from "@/context/theme-context";
import { useAppSheet } from "@/context/sheet-context";
import { usePlayer, usePlayerProgress } from "@/context/player-context";
import { useData } from "@/context/data-context";
import { useAuth } from "@/context/auth-context";
import { Tap } from "@/components/tap";
import { resolveUrl } from "@/lib/api";

const MiniProgressBar = React.memo(function MiniProgressBar({
  accentColor,
}: {
  accentColor: string;
}) {
  const { positionSec, durationSec } = usePlayerProgress();
  const pct = durationSec > 0 ? Math.min(100, (positionSec / durationSec) * 100) : 0;
  return (
    <View style={styles.progressTrack}>
      <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: accentColor }]} />
    </View>
  );
});

export function MiniPlayer({
  inline = false,
  docked = false,
}: {
  inline?: boolean;
  docked?: boolean;
}) {
  const { colors, mode } = useAppTheme();
  const { showSheet } = useAppSheet();
  const insets = useSafeAreaInsets();
  const { user, signInWithGoogle } = useAuth();
  const {
    currentSong,
    isPlaying,
    isBuffering,
    togglePlayPause,
    nextSong,
    prevSong,
    setNowPlayingOpen,
  } = usePlayer();
  const { favoriteIds, toggleFavorite } = useData();
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const barOpacity = useRef(new Animated.Value(1)).current;
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const showEvt = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvt = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const s1 = Keyboard.addListener(showEvt, () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      barOpacity.setValue(0);
      setKeyboardOpen(true);
    });
    const s2 = Keyboard.addListener(hideEvt, () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      hideTimerRef.current = setTimeout(() => {
        setKeyboardOpen(false);
        Animated.timing(barOpacity, {
          toValue: 1,
          duration: 140,
          useNativeDriver: true,
        }).start();
      }, Platform.OS === "android" ? 180 : 0);
    });
    return () => {
      s1.remove();
      s2.remove();
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, [barOpacity]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_evt, gesture) =>
          Math.abs(gesture.dx) > 26 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.6,
        onPanResponderRelease: (_evt, gesture) => {
          if (gesture.dx < -48) nextSong();
          else if (gesture.dx > 48) prevSong();
        },
      }),
    [nextSong, prevSong]
  );

  if (!currentSong || keyboardOpen) return null;

  const isFav = favoriteIds.has(String(currentSong.id));
  const cover = resolveUrl(currentSong.coverUrl);

  const card = (
    <Animated.View
      {...panResponder.panHandlers}
      style={[
        inline || docked ? styles.inlineWrapper : styles.wrapper,
        !inline && !docked && { bottom: Math.max(10, insets.bottom + 4) },
        {
          opacity: barOpacity,
          backgroundColor: mode === "dark" ? "#141414" : "#f6f7fa",
          borderColor:
            mode === "dark" ? "rgba(255, 255, 255, 0.1)" : "rgba(15, 23, 42, 0.12)",
        },
      ]}
    >
      <Tap activeScale={0.99} style={styles.row} onPress={() => setNowPlayingOpen(true)}>
        {cover ? (
          <Image source={{ uri: cover }} style={styles.art} contentFit="cover" />
        ) : (
          <View style={[styles.art, { backgroundColor: colors.surfaceAlt, alignItems: "center", justifyContent: "center" }]}>
            <Ionicons name="musical-notes" size={18} color={colors.muted} />
          </View>
        )}

        <View style={styles.meta}>
          <Text numberOfLines={1} style={[styles.title, { color: colors.fg }]}>
            {currentSong.title}
          </Text>
          <Text numberOfLines={1} style={[styles.artist, { color: colors.muted }]}>
            {currentSong.artist}
          </Text>
        </View>

        <Tap
          activeScale={0.86}
          onPress={(e) => {
            e.stopPropagation();
            if (!user) {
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
                      if (res.ok) toggleFavorite(currentSong);
                    },
                  },
                ],
              });
              return;
            }
            toggleFavorite(currentSong);
          }}
          hitSlop={10}
          style={styles.iconBtn}
        >
          <Ionicons
            name={isFav ? "star" : "star-outline"}
            size={20}
            color={isFav ? colors.accent : colors.muted}
          />
        </Tap>

        <Tap
          activeScale={0.88}
          onPress={(e) => {
            e.stopPropagation();
            togglePlayPause();
          }}
          hitSlop={10}
          style={[
            styles.playBtn,
            { backgroundColor: mode === "dark" ? "#ffffff" : "#161a22" },
          ]}
        >
          {isBuffering && !isPlaying ? (
            <ActivityIndicator size="small" color={mode === "dark" ? "#080808" : "#ffffff"} />
          ) : (
            <Ionicons
              name={isPlaying ? "pause" : "play"}
              size={17}
              color={mode === "dark" ? "#080808" : "#ffffff"}
              style={!isPlaying ? { marginLeft: 2 } : undefined}
            />
          )}
        </Tap>
      </Tap>

      <MiniProgressBar accentColor={colors.accent} />
    </Animated.View>
  );

  if (docked) {
    return (
      <View
        style={[
          styles.dockedShell,
          {
            backgroundColor: colors.bg,
            borderTopColor:
              mode === "dark" ? "rgba(255, 255, 255, 0.06)" : "rgba(15, 23, 42, 0.08)",
            paddingBottom: Math.max(insets.bottom, 10) + 4,
          },
        ]}
      >
        {card}
      </View>
    );
  }

  return card;
}

const styles = StyleSheet.create({
  dockedShell: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 12,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  inlineWrapper: {
    width: "100%",
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
    elevation: 10,
    shadowColor: "#000",
    shadowOpacity: 0.28,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  wrapper: {
    position: "absolute",
    left: 14,
    right: 14,
    borderRadius: 20,
    borderWidth: 1,
    overflow: "hidden",
    elevation: 12,
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 10,
  },
  art: {
    width: 42,
    height: 42,
    borderRadius: 8,
  },
  meta: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 13,
    fontWeight: "700",
  },
  artist: {
    fontSize: 12,
    marginTop: 1,
  },
  iconBtn: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  playBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  progressTrack: {
    height: 3,
    width: "100%",
    backgroundColor: "rgba(128,128,128,0.22)",
  },
  progressFill: {
    height: "100%",
  },
});
