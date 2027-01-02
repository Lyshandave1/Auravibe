import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  FlatList,
  Modal,
  Pressable as RNPressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import Slider from "@react-native-community/slider";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { usePlayer, usePlayerProgress } from "@/context/player-context";
import { useData } from "@/context/data-context";
import { useAuth } from "@/context/auth-context";
import { useAppSheet } from "@/context/sheet-context";
import { PlayingBars } from "@/components/playing-bars";
import { Tap as Pressable } from "@/components/tap";
import { formatDuration, resolveUrl } from "@/lib/api";
import { getOfflineCoverUriSync } from "@/lib/offline-db";
import { Song } from "@/types/api";

const QueueDivider = () => <View style={styles.queueDivider} />;

interface LyricRowProps {
  text: string;
  state: "past" | "active" | "upcoming";
  onPress: () => void;
  onMeasure: (y: number) => void;
}

const LyricRow = React.memo(function LyricRow({
  text,
  state,
  onPress,
  onMeasure,
}: LyricRowProps) {
  // Unmistakable Apple-Music contrast: bright 100% white active line vs clearly dimmed upcoming/past lines (zero blur)
  const targetOpacity = state === "active" ? 1 : state === "past" ? 0.24 : 0.38;
  const targetShift = state === "active" ? 0 : 1.5;

  const opacityAnim = useRef(new Animated.Value(targetOpacity)).current;
  const shiftAnim = useRef(new Animated.Value(targetShift)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(opacityAnim, {
        toValue: targetOpacity,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(shiftAnim, {
        toValue: targetShift,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [targetOpacity, targetShift, opacityAnim, shiftAnim]);

  return (
    <Pressable
      onPress={onPress}
      onLayout={(e) => onMeasure(e.nativeEvent.layout.y)}
      style={styles.lyricTap}
    >
      <Animated.Text
        style={[
          styles.lyricLine,
          state === "active" && styles.lyricLineActive,
          {
            opacity: opacityAnim,
            transform: [{ translateY: shiftAnim }],
          },
        ]}
      >
        {text}
      </Animated.Text>
    </Pressable>
  );
});

/** 60fps GPU-animated liquid background that visibly moves for 100% of covers (colorful & monochrome) */
function AnimatedNowPlayingBg({ cover }: { cover: string }) {
  const drift1 = useRef(new Animated.Value(0)).current;
  const orbX = useRef(new Animated.Value(0)).current;
  const orbY = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const a1 = Animated.loop(
      Animated.sequence([
        Animated.timing(drift1, {
          toValue: 1,
          duration: 9000,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(drift1, {
          toValue: 0,
          duration: 9000,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );
    // Independent X (7.8s) & Y (5.9s) bounce loops so the orb smoothly glides & bounces across top, bottom, left & right!
    const ax = Animated.loop(
      Animated.sequence([
        Animated.timing(orbX, {
          toValue: 1,
          duration: 7800,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(orbX, {
          toValue: 0,
          duration: 7800,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );
    const ay = Animated.loop(
      Animated.sequence([
        Animated.timing(orbY, {
          toValue: 1,
          duration: 5900,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(orbY, {
          toValue: 0,
          duration: 5900,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ])
    );
    a1.start();
    ax.start();
    ay.start();
    return () => {
      a1.stop();
      ax.stop();
      ay.stop();
    };
  }, [drift1, orbX, orbY]);

  const tx1 = drift1.interpolate({ inputRange: [0, 1], outputRange: [-34, 34] });
  const ty1 = drift1.interpolate({ inputRange: [0, 1], outputRange: [-28, 30] });
  const sc1 = drift1.interpolate({ inputRange: [0, 1], outputRange: [1.32, 1.48] });

  const tx2 = orbX.interpolate({ inputRange: [0, 1], outputRange: [-130, 130] });
  const ty2 = orbY.interpolate({ inputRange: [0, 1], outputRange: [-230, 230] });
  const sc2 = orbY.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.08] });

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {/* Base static blurred cover */}
      {cover ? (
        <Image
          source={{ uri: cover }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={0}
          blurRadius={46}
        />
      ) : null}

      {/* Drifting cover layer 1 */}
      {cover ? (
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            {
              opacity: 0.65,
              transform: [{ translateX: tx1 }, { translateY: ty1 }, { scale: sc1 }],
            },
          ]}
        >
          <Image
            source={{ uri: cover }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={0}
            blurRadius={54}
          />
        </Animated.View>
      ) : null}

      {/* Counter-drifting light/depth cloud so even pure B&W / monochrome covers visibly move */}
      <Animated.View
        style={[
          styles.depthCloud,
          {
            transform: [{ translateX: tx2 }, { translateY: ty2 }, { scale: sc2 }],
          },
        ]}
      />

      {/* Adaptive dark readability scrim (keeps white lyrics razor-sharp) */}
      <LinearGradient
        colors={["rgba(8,8,8,0.46)", "rgba(8,8,8,0.56)", "rgba(8,8,8,0.88)"]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

const NowPlayingScrubber = React.memo(function NowPlayingScrubber({
  seekTo,
}: {
  seekTo: (sec: number) => Promise<void>;
}) {
  const { positionSec, durationSec } = usePlayerProgress();
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubSec, setScrubSec] = useState(0);

  const maxDur = Math.max(1, durationSec);
  const displayPos = Math.max(0, Math.min(isScrubbing ? scrubSec : positionSec, maxDur));
  const remaining = Math.max(0, durationSec - displayPos);

  return (
    <View style={styles.scrubberWrap}>
      <Slider
        style={{ width: "100%", height: 36 }}
        minimumValue={0}
        maximumValue={maxDur}
        value={displayPos}
        tapToSeek
        minimumTrackTintColor="#ffffff"
        maximumTrackTintColor="rgba(255,255,255,0.28)"
        thumbTintColor="#ffffff"
        onSlidingStart={(val) => {
          setIsScrubbing(true);
          setScrubSec(val);
        }}
        onValueChange={(val) => {
          setScrubSec(val);
        }}
        onSlidingComplete={(val) => {
          // Trigger optimistic seek BEFORE releasing scrubbing so the thumb NEVER snaps back
          seekTo(val);
          setScrubSec(val);
          setIsScrubbing(false);
        }}
      />
      <View style={styles.timeRow}>
        <Text style={styles.timeText}>{formatDuration(displayPos)}</Text>
        <Text style={styles.timeText}>-{formatDuration(remaining)}</Text>
      </View>
    </View>
  );
});

export function NowPlayingModal() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const {
    currentSong,
    queue,
    currentIndex,
    isPlaying,
    isBuffering,
    durationSec,
    shuffle,
    repeat,
    karaokeMode,
    vocalLevel,
    nowPlayingOpen,
    lyrics,
    plainLyrics,
    lrcDuration,
    lyricsLoading,
    getPreciseTime,
    setNowPlayingOpen,
    togglePlayPause,
    nextSong,
    prevSong,
    seekTo,
    toggleShuffle,
    cycleRepeat,
    toggleKaraoke,
    setVocalLevel,
    playSong,
  } = usePlayer();
  const {
    favoriteIds,
    toggleFavorite,
    playlists,
    addSongToPlaylist,
    removeSongFromPlaylist,
  } = useData();
  const { user, signInWithGoogle } = useAuth();
  const { showSheet } = useAppSheet();

  const [mode, setMode] = useState<"player" | "lyrics" | "queue">("player");
  const [menuOpen, setMenuOpen] = useState(false);
  const [playlistPickerOpen, setPlaylistPickerOpen] = useState(false);
  const [dragVocal, setDragVocal] = useState<number | null>(null);
  const modeAnim = useRef(new Animated.Value(1)).current;
  const menuSlideY = useRef(new Animated.Value(280)).current;
  const menuBackdrop = useRef(new Animated.Value(0)).current;
  const [preciseLyricTime, setPreciseLyricTime] = useState(0);
  const [lyricsReady, setLyricsReady] = useState(true);
  const [tappedLyricOverride, setTappedLyricOverride] = useState<{
    idx: number;
    until: number;
  } | null>(null);
  const lyricsScrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const lineOffsetsRef = useRef<Record<number, number>>({});
  const lyricsViewportHRef = useRef(420);
  const userScrollingUntilRef = useRef(0);
  const needsInstantSnapRef = useRef(false);
  const pendingSongTransitionRef = useRef(false);
  const isTransitioningRef = useRef(false);
  const transitionAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const prevActiveIdxRef = useRef(-1);

  // Studio Master Zero-Offset Lock + Audio Output Latency (-0.22s) + Record-Label Intro-Bumper Compensation (exact match with desktop Lyrics.tsx)
  const effectiveSyncOffset = useMemo(() => {
    const AUDIO_LATENCY_COMP = -0.22;
    const refLrcDur = Number(lrcDuration || currentSong?.duration || 0);
    if (durationSec > 45 && refLrcDur > 45) {
      const extraSec = durationSec - refLrcDur;
      if (extraSec >= 3.5 && extraSec <= 18) {
        return AUDIO_LATENCY_COMP - Math.min(7.5, Math.round(extraSec * 0.53 * 100) / 100);
      }
    }
    return AUDIO_LATENCY_COMP;
  }, [durationSec, lrcDuration, currentSong?.duration]);

  // High-precision 60ms clock directly from ExoPlayer JSI while Lyrics tab is visible (0 lag!)
  useEffect(() => {
    if (!nowPlayingOpen || mode !== "lyrics") return;
    setPreciseLyricTime(getPreciseTime());
    if (!isPlaying) return;
    const timer = setInterval(() => {
      setPreciseLyricTime(getPreciseTime());
    }, 60);
    return () => clearInterval(timer);
  }, [nowPlayingOpen, mode, isPlaying, getPreciseTime]);

  const activeLyricIndex = useMemo(() => {
    if (!nowPlayingOpen || mode !== "lyrics" || !lyrics.length) return -1;
    if (tappedLyricOverride && Date.now() < tappedLyricOverride.until) {
      return Math.min(tappedLyricOverride.idx, lyrics.length - 1);
    }
    const effectiveTime = preciseLyricTime + effectiveSyncOffset;
    let active = -1;
    for (let i = 0; i < lyrics.length; i++) {
      const t = lyrics[i].time ?? lyrics[i].t ?? 0;
      if (effectiveTime >= t) active = i;
      else break;
    }
    return active;
  }, [lyrics, mode, nowPlayingOpen, preciseLyricTime, effectiveSyncOffset, tappedLyricOverride]);

  const prevLyricsSongIdRef = useRef<string | undefined>(undefined);
  const wasLyricsVisibleRef = useRef(false);
  const lyricsFadeAnim = useRef(new Animated.Value(1)).current;
  const lyricsSlideAnim = useRef(new Animated.Value(0)).current;

  // Reset measured offsets & tap override when song changes
  useEffect(() => {
    lineOffsetsRef.current = {};
    needsInstantSnapRef.current = false;
    prevActiveIdxRef.current = -1;
    setTappedLyricOverride(null);
    setLyricsReady(true);
    lyricsScrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [currentSong?.id]);

  // Stop any in-flight lyrics transition on unmount
  useEffect(() => {
    return () => {
      transitionAnimRef.current?.stop();
      transitionAnimRef.current = null;
      isTransitioningRef.current = false;
    };
  }, []);

  // Arm instant (non-animated) snap when entering Lyrics mid-song, or uninterrupted silky GPU rise on song auto-next
  useEffect(() => {
    const isLyricsVisible = Boolean(nowPlayingOpen && mode === "lyrics");
    const wasVisible = wasLyricsVisibleRef.current;
    wasLyricsVisibleRef.current = isLyricsVisible;
    if (!isLyricsVisible) {
      pendingSongTransitionRef.current = false;
      transitionAnimRef.current?.stop();
      transitionAnimRef.current = null;
      isTransitioningRef.current = false;
      return;
    }

    const songId = currentSong?.id ? String(currentSong.id) : undefined;
    const songChangedWhileViewingLyrics =
      wasVisible && Boolean(prevLyricsSongIdRef.current) && songId !== prevLyricsSongIdRef.current;
    prevLyricsSongIdRef.current = songId;

    if (songChangedWhileViewingLyrics) {
      pendingSongTransitionRef.current = true;
      transitionAnimRef.current?.stop();
      transitionAnimRef.current = null;
      isTransitioningRef.current = false;
      userScrollingUntilRef.current = 0;
      needsInstantSnapRef.current = false;
      setLyricsReady(true);
      lyricsScrollRef.current?.scrollTo({ y: 0, animated: false });
    }

    // Run uninterrupted 420ms GPU ease-out glide once the new song's lyrics are ready
    if (pendingSongTransitionRef.current) {
      if (lyricsLoading) {
        lyricsFadeAnim.setValue(0);
        lyricsSlideAnim.setValue(38);
        return;
      }
      pendingSongTransitionRef.current = false;
      isTransitioningRef.current = true;
      lyricsScrollRef.current?.scrollTo({ y: 0, animated: false });
      lyricsFadeAnim.setValue(0);
      lyricsSlideAnim.setValue(40);
      const anim = Animated.parallel([
        Animated.timing(lyricsFadeAnim, {
          toValue: 1,
          duration: 360,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(lyricsSlideAnim, {
          toValue: 0,
          duration: 420,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]);
      transitionAnimRef.current = anim;
      anim.start(() => {
        if (transitionAnimRef.current === anim) {
          transitionAnimRef.current = null;
          isTransitioningRef.current = false;
        }
      });
      return;
    }

    // Don't stomp an in-flight song-change glide when lyrics state settles
    if (isTransitioningRef.current) return;

    userScrollingUntilRef.current = 0;
    lyricsFadeAnim.setValue(1);
    lyricsSlideAnim.setValue(0);

    if (!lyrics.length) {
      needsInstantSnapRef.current = false;
      setLyricsReady(true);
      return;
    }

    const liveTime = getPreciseTime();
    setPreciseLyricTime(liveTime);
    const effectiveTime = liveTime + effectiveSyncOffset;
    let targetIdx = -1;
    for (let i = 0; i < lyrics.length; i++) {
      const t = lyrics[i].time ?? lyrics[i].t ?? 0;
      if (effectiveTime >= t) targetIdx = i;
      else break;
    }
    if (targetIdx <= 0) {
      needsInstantSnapRef.current = false;
      setLyricsReady(true);
      return;
    }
    needsInstantSnapRef.current = true;
    setLyricsReady(false);
    // Safety fallback so lyrics are guaranteed visible even if layout fires late
    const safety = setTimeout(() => {
      needsInstantSnapRef.current = false;
      setLyricsReady(true);
    }, 120);
    return () => clearTimeout(safety);
  }, [nowPlayingOpen, mode, currentSong?.id, lyrics, lyricsLoading, effectiveSyncOffset, getPreciseTime, lyricsFadeAnim, lyricsSlideAnim]);

  // Auto-scroll: instant snap (animated: false) on entry, smooth glide (animated: true) during playback & song restart
  useEffect(() => {
    const prevIdx = prevActiveIdxRef.current;
    prevActiveIdxRef.current = activeLyricIndex;
    if (!nowPlayingOpen || mode !== "lyrics") return;
    if (Date.now() < userScrollingUntilRef.current) return;

    // Smoothly glide back to top when a song restarts (e.g. Repeat One or seeking to intro from near the end)
    if (activeLyricIndex < 0 && prevIdx > 2) {
      lyricsScrollRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    if (activeLyricIndex < 0) return;

    const y = lineOffsetsRef.current[activeLyricIndex];
    if (typeof y === "number") {
      const centerOffset = Math.round(lyricsViewportHRef.current * 0.34);
      const instant = needsInstantSnapRef.current;
      lyricsScrollRef.current?.scrollTo({
        y: Math.max(0, y - centerOffset),
        animated: !instant,
      });
      if (instant) {
        needsInstantSnapRef.current = false;
        setLyricsReady(true);
      }
    }
  }, [activeLyricIndex, mode, nowPlayingOpen]);

  // Smooth 60fps GPU fade/lift when switching between Player, Lyrics, and Up Next
  useEffect(() => {
    modeAnim.setValue(0);
    Animated.timing(modeAnim, {
      toValue: 1,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [mode, modeAnim]);

  // Animate in-modal 3-dot sheet smoothly on GPU
  useEffect(() => {
    if (!menuOpen) return;
    menuSlideY.setValue(260);
    menuBackdrop.setValue(0);
    Animated.parallel([
      Animated.timing(menuBackdrop, {
        toValue: 1,
        duration: 160,
        useNativeDriver: true,
      }),
      Animated.timing(menuSlideY, {
        toValue: 0,
        duration: 210,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [menuOpen, menuSlideY, menuBackdrop]);

  const closeMenu = useCallback(() => {
    Animated.parallel([
      Animated.timing(menuBackdrop, {
        toValue: 0,
        duration: 130,
        useNativeDriver: true,
      }),
      Animated.timing(menuSlideY, {
        toValue: 260,
        duration: 160,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start(() => {
      setMenuOpen(false);
      setPlaylistPickerOpen(false);
    });
  }, [menuBackdrop, menuSlideY]);

  if (!currentSong) return null;

  const isFav = favoriteIds.has(String(currentSong.id));
  const cover = getOfflineCoverUriSync(currentSong.id) || resolveUrl(currentSong.coverUrl, "full");

  const openArtist = () => {
    setMenuOpen(false);
    setPlaylistPickerOpen(false);
    setNowPlayingOpen(false);
    router.push({ pathname: "/artist/[name]", params: { name: currentSong.artist } });
  };

  return (
    <Modal
      visible={nowPlayingOpen}
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={() => {
        if (menuOpen) closeMenu();
        else setNowPlayingOpen(false);
      }}
    >
      <View style={styles.root}>
        {/* 60fps GPU-Animated Liquid Background + Adaptive Dark Readability Scrim */}
        <AnimatedNowPlayingBg cover={cover} />

        {/* Sleek Apple Music Header: Minimal Chevron Down + In-Modal More */}
        <View style={[styles.header, { paddingTop: Math.max(10, insets.top + 4) }]}>
          <Pressable
            onPress={() => setNowPlayingOpen(false)}
            style={styles.headerIconBtn}
            hitSlop={12}
            activeOpacity={0.55}
          >
            <Ionicons name="chevron-down" size={24} color="rgba(255,255,255,0.88)" />
          </Pressable>
          <Pressable
            onPress={() => {
              setPlaylistPickerOpen(false);
              setMenuOpen(true);
            }}
            style={styles.headerIconBtn}
            hitSlop={12}
            activeOpacity={0.55}
          >
            <Ionicons name="ellipsis-horizontal" size={21} color="rgba(255,255,255,0.88)" />
          </Pressable>
        </View>

        <Animated.View
          style={{
            flex: 1,
            opacity: modeAnim.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }),
            transform: [
              {
                translateY: modeAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [8, 0],
                }),
              },
            ],
          }}
        >

        {/* MODE 1: PLAYER */}
        {mode === "player" && (
          <View style={styles.playerBody}>
            <View style={styles.artWrap}>
              <View style={styles.artShadow}>
                {cover ? (
                  <Image source={{ uri: cover }} style={[styles.art, { backgroundColor: "#1a1a1a" }]} contentFit="cover" cachePolicy="memory-disk" priority="high" transition={0} />
                ) : (
                  <View style={[styles.art, styles.artFallback]}>
                    <Ionicons name="musical-notes" size={64} color="rgba(255,255,255,0.45)" />
                  </View>
                )}
              </View>
            </View>

            <View style={styles.lowerSection}>
              <View style={styles.titleRow}>
                <Pressable onPress={openArtist} style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={styles.songTitle}>
                    {currentSong.title}
                  </Text>
                  <Text numberOfLines={1} style={styles.songArtist}>
                    {currentSong.artist} ›
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    if (!user) {
                      setNowPlayingOpen(false);
                      setTimeout(() => {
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
                      }, 120);
                      return;
                    }
                    toggleFavorite(currentSong);
                  }}
                  style={styles.favBtn}
                  hitSlop={10}
                  activeOpacity={0.55}
                >
                  <Ionicons
                    name={isFav ? "star" : "star-outline"}
                    size={22}
                    color={isFav ? "#8467F2" : "rgba(255,255,255,0.82)"}
                  />
                </Pressable>
              </View>

              <NowPlayingScrubber seekTo={seekTo} />

              <View style={styles.controlsRow}>
                <Pressable onPress={toggleShuffle} style={styles.ctrlBtn} hitSlop={10} activeOpacity={0.55}>
                  <Ionicons
                    name="shuffle"
                    size={21}
                    color={shuffle ? "#8467F2" : "rgba(255,255,255,0.62)"}
                  />
                </Pressable>

                <Pressable onPress={prevSong} style={styles.ctrlBtn} hitSlop={10} activeOpacity={0.55}>
                  <Ionicons name="play-skip-back" size={32} color="#ffffff" />
                </Pressable>

                <Pressable onPress={togglePlayPause} style={styles.bigPlayBtn} hitSlop={10} activeOpacity={0.6}>
                  {isBuffering && !isPlaying ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Ionicons
                      name={isPlaying ? "pause" : "play"}
                      size={44}
                      color="#ffffff"
                      style={!isPlaying ? { marginLeft: 4 } : undefined}
                    />
                  )}
                </Pressable>

                <Pressable onPress={nextSong} style={styles.ctrlBtn} hitSlop={10} activeOpacity={0.55}>
                  <Ionicons name="play-skip-forward" size={32} color="#ffffff" />
                </Pressable>

                <Pressable onPress={cycleRepeat} style={styles.ctrlBtn} hitSlop={10} activeOpacity={0.55}>
                  <View style={{ position: "relative" }}>
                    <Ionicons
                      name="repeat"
                      size={21}
                      color={repeat !== "off" ? "#8467F2" : "rgba(255,255,255,0.62)"}
                    />
                    {repeat === "one" && (
                      <View
                        style={{
                          position: "absolute",
                          top: -4,
                          right: -6,
                          width: 13,
                          height: 13,
                          borderRadius: 7,
                          backgroundColor: "#8467F2",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text style={{ color: "#ffffff", fontSize: 8, fontWeight: "800" }}>1</Text>
                      </View>
                    )}
                  </View>
                </Pressable>
              </View>
            </View>
          </View>
        )}

        {/* MODE 2: SYNCED LYRICS (Apple Music / Desktop Auravibe style) */}
        {mode === "lyrics" && (
          <View style={styles.subBody}>
            <Pressable
              onPress={() => setMode("player")}
              activeOpacity={0.7}
              style={styles.miniHeader}
            >
              {cover ? <Image source={{ uri: cover }} style={[styles.miniArt, { backgroundColor: "#1a1a1a" }]} contentFit="cover" cachePolicy="memory-disk" transition={0} /> : null}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={styles.miniTitle}>
                  {currentSong.title}
                </Text>
                <Text numberOfLines={1} style={styles.miniArtist}>
                  {currentSong.artist}
                </Text>
              </View>
            </Pressable>

            <Animated.View
              style={{
                flex: 1,
                opacity: lyricsReady || lyricsLoading || !lyrics.length ? lyricsFadeAnim : 0,
                transform: [{ translateY: lyricsSlideAnim }],
              }}
              onLayout={(e) => {
                lyricsViewportHRef.current = e.nativeEvent.layout.height || 420;
              }}
            >
              <ScrollView
                ref={lyricsScrollRef}
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingTop: 22, paddingBottom: 160, gap: 22 }}
                showsVerticalScrollIndicator={false}
                fadingEdgeLength={52}
                overScrollMode="never"
                removeClippedSubviews
                onScrollBeginDrag={() => {
                  userScrollingUntilRef.current = Date.now() + 4500;
                }}
              >
                {lyricsLoading ? (
                  <ActivityIndicator size="small" color="#ffffff" style={{ marginTop: 48 }} />
                ) : lyrics.length > 0 ? (
                  lyrics.map((line, i) => {
                    const t = line.time ?? line.t ?? 0;
                    const state: "past" | "active" | "upcoming" =
                      i === activeLyricIndex
                        ? "active"
                        : activeLyricIndex >= 0 && i < activeLyricIndex
                          ? "past"
                          : "upcoming";
                    return (
                      <LyricRow
                        key={`${i}-${t}`}
                        text={line.text}
                        state={state}
                        onPress={() => {
                          const rawTarget = Math.max(0, t - effectiveSyncOffset + 0.04);
                          const targetAudioSec =
                            durationSec > 2 ? Math.min(rawTarget, durationSec - 0.5) : rawTarget;
                          userScrollingUntilRef.current = 0;
                          setTappedLyricOverride({ idx: i, until: Date.now() + 650 });
                          setPreciseLyricTime(targetAudioSec);
                          seekTo(targetAudioSec);
                        }}
                        onMeasure={(y) => {
                          lineOffsetsRef.current[i] = y;
                          if (needsInstantSnapRef.current && i === activeLyricIndex) {
                            const centerOffset = Math.round(lyricsViewportHRef.current * 0.34);
                            lyricsScrollRef.current?.scrollTo({
                              y: Math.max(0, y - centerOffset),
                              animated: false,
                            });
                            needsInstantSnapRef.current = false;
                            setLyricsReady(true);
                          }
                        }}
                      />
                    );
                  })
                ) : plainLyrics ? (
                  <Text style={styles.plainLyrics}>{plainLyrics}</Text>
                ) : (
                  <Text style={styles.emptyText}>No lyrics available for this song yet.</Text>
                )}
              </ScrollView>
            </Animated.View>
          </View>
        )}

        {/* MODE 3: APPLE MUSIC BORDERLESS UP NEXT QUEUE (Virtualized 60fps FlatList) */}
        {mode === "queue" && (
          <View style={styles.subBody}>
            <Pressable
              onPress={() => setMode("player")}
              activeOpacity={0.7}
              style={styles.miniHeader}
            >
              {cover ? <Image source={{ uri: cover }} style={[styles.miniArt, { backgroundColor: "#1a1a1a" }]} contentFit="cover" cachePolicy="memory-disk" transition={0} /> : null}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={styles.miniTitle}>
                  {currentSong.title}
                </Text>
                <Text numberOfLines={1} style={styles.miniArtist}>
                  {currentSong.artist}
                </Text>
              </View>
            </Pressable>

            <View style={styles.queueHeaderRow}>
              <Text style={styles.queueHeading}>Playing Next</Text>
              <Text style={styles.queueCount}>{queue.length} songs</Text>
            </View>

            <FlatList<Song>
              data={queue}
              keyExtractor={(item, idx) => `${item.id}-${idx}`}
              style={{ flex: 1 }}
              contentContainerStyle={{ paddingTop: 16, paddingBottom: 32 }}
              showsVerticalScrollIndicator={false}
              fadingEdgeLength={20}
              overScrollMode="never"
              initialNumToRender={14}
              maxToRenderPerBatch={14}
              windowSize={7}
              getItemLayout={(_data, index) => ({
                length: 62,
                offset: 62 * index,
                index,
              })}
              ItemSeparatorComponent={QueueDivider}
              renderItem={({ item: song, index: idx }) => {
                const isCurrent = idx === currentIndex;
                const sCover = resolveUrl(song.coverUrl);
                return (
                  <Pressable
                    activeOpacity={0.55}
                    onPress={() => {
                      if (isCurrent) togglePlayPause();
                      else playSong(song, queue);
                    }}
                    style={styles.queueItem}
                  >
                    <View style={styles.queueArtWrap}>
                      {sCover ? (
                        <Image source={{ uri: sCover }} style={[styles.queueArt, { backgroundColor: "rgba(255,255,255,0.1)" }]} contentFit="cover" cachePolicy="memory-disk" transition={0} />
                      ) : (
                        <View style={[styles.queueArt, { backgroundColor: "rgba(255,255,255,0.12)" }]} />
                      )}
                      {isCurrent && (
                        <View style={styles.queuePlayingOverlay}>
                          <PlayingBars playing={isPlaying} color="#ffffff" />
                        </View>
                      )}
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        numberOfLines={1}
                        style={[styles.queueTitle, isCurrent && { color: "#A28AF9" }]}
                      >
                        {song.title}
                      </Text>
                      <Text numberOfLines={1} style={styles.queueArtist}>
                        {song.artist}
                      </Text>
                    </View>
                    <Text style={styles.queueDur}>{formatDuration(song.duration)}</Text>
                  </Pressable>
                );
              }}
            />
          </View>
        )}
        </Animated.View>

        {/* Borderless Apple Music Sing Vocal Level Slider (visible whenever Karaoke Sing Mode is ON) */}
        {karaokeMode && (
          <View style={styles.singSliderWrap}>
            <Ionicons name="mic-off-outline" size={15} color="rgba(255,255,255,0.62)" />
            <Slider
              style={{ flex: 1, height: 30 }}
              minimumValue={0}
              maximumValue={100}
              step={20}
              value={dragVocal ?? vocalLevel}
              tapToSeek
              minimumTrackTintColor="#ffffff"
              maximumTrackTintColor="rgba(255,255,255,0.24)"
              thumbTintColor="#ffffff"
              onValueChange={(val) => setDragVocal(Math.round(val / 20) * 20)}
              onSlidingComplete={(val) => {
                setDragVocal(null);
                setVocalLevel(val);
              }}
            />
            <Ionicons name="mic" size={15} color="rgba(255,255,255,0.9)" />
          </View>
        )}

        {/* Apple Music Floating Bottom Icon Bar (Lyrics · Sing/Karaoke · Queue Music) */}
        <View style={[styles.dockWrap, { paddingBottom: Math.max(18, insets.bottom + 10) }]}>
          <Pressable
            activeOpacity={0.5}
            hitSlop={16}
            accessibilityLabel="Lyrics"
            onPress={() => setMode((m) => (m === "lyrics" ? "player" : "lyrics"))}
            style={[styles.dockIconBtn, mode === "lyrics" && styles.dockIconBtnActive]}
          >
            <MaterialIcons
              name="lyrics"
              size={22}
              color={mode === "lyrics" ? "#080808" : "rgba(255,255,255,0.72)"}
            />
          </Pressable>

          <Pressable
            activeOpacity={0.5}
            hitSlop={16}
            accessibilityLabel={karaokeMode ? "Turn off Karaoke Sing mode" : "Turn on Karaoke Sing mode"}
            onPress={toggleKaraoke}
            style={[styles.dockIconBtn, karaokeMode && styles.dockIconBtnActive]}
          >
            <Ionicons
              name={karaokeMode ? "mic" : "mic-outline"}
              size={22}
              color={karaokeMode ? "#080808" : "rgba(255,255,255,0.72)"}
            />
          </Pressable>

          <Pressable
            activeOpacity={0.5}
            hitSlop={16}
            accessibilityLabel="Up Next"
            onPress={() => setMode((m) => (m === "queue" ? "player" : "queue"))}
            style={[styles.dockIconBtn, mode === "queue" && styles.dockIconBtnActive]}
          >
            <MaterialIcons
              name="queue-music"
              size={26}
              color={mode === "queue" ? "#080808" : "rgba(255,255,255,0.72)"}
            />
          </Pressable>
        </View>

        {/* In-Modal 60fps Song Action Sheet (opens OVER Now Playing without ever closing it!) */}
        {menuOpen && (
          <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
            <Animated.View style={[styles.menuBackdrop, { opacity: menuBackdrop }]}>
              <RNPressable style={StyleSheet.absoluteFill} onPress={closeMenu} />
            </Animated.View>
            <Animated.View
              style={[
                styles.menuSheet,
                {
                  paddingBottom: Math.max(22, insets.bottom + 12),
                  transform: [{ translateY: menuSlideY }],
                },
              ]}
            >
              <View style={styles.menuGrabber} />
              <View style={styles.menuHeader}>
                {cover ? (
                  <Image source={{ uri: cover }} style={[styles.miniArt, { backgroundColor: "#1a1a1a" }]} contentFit="cover" cachePolicy="memory-disk" transition={0} />
                ) : (
                  <View style={[styles.miniArt, { backgroundColor: "rgba(255,255,255,0.12)" }]} />
                )}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={styles.miniTitle}>
                    {currentSong.title}
                  </Text>
                  <Text numberOfLines={1} style={styles.miniArtist}>
                    {currentSong.artist}
                  </Text>
                </View>
              </View>

              {!playlistPickerOpen ? (
                <View style={styles.menuList}>
                  <Pressable
                    activeOpacity={0.55}
                    onPress={() => {
                      if (!user) {
                        closeMenu();
                        setNowPlayingOpen(false);
                        setTimeout(() => {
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
                        }, 160);
                        return;
                      }
                      toggleFavorite(currentSong);
                      closeMenu();
                    }}
                    style={styles.menuRow}
                  >
                    <Ionicons
                      name={isFav ? "star" : "star-outline"}
                      size={20}
                      color={isFav ? "#8467F2" : "#ffffff"}
                    />
                    <Text style={styles.menuRowText}>
                      {isFav ? "Remove from Favorites" : "Add to Favorites"}
                    </Text>
                  </Pressable>

                  <Pressable
                    activeOpacity={0.55}
                    onPress={() => {
                      if (!user) {
                        closeMenu();
                        setNowPlayingOpen(false);
                        setTimeout(() => {
                          showSheet({
                            title: "Sign in required",
                            subtitle: "Sign in to add songs to your Playlists.",
                            actions: [
                              {
                                label: "Continue with Google",
                                icon: "logo-google",
                                tone: "accent",
                                onPress: async () => {
                                  await signInWithGoogle();
                                },
                              },
                            ],
                          });
                        }, 160);
                        return;
                      }
                      setPlaylistPickerOpen(true);
                    }}
                    style={styles.menuRow}
                  >
                    <Ionicons name="add-circle-outline" size={20} color="#ffffff" />
                    <Text style={styles.menuRowText}>Add to Playlist</Text>
                    <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.45)" />
                  </Pressable>

                  <Pressable activeOpacity={0.55} onPress={openArtist} style={styles.menuRow}>
                    <Ionicons name="person-outline" size={20} color="#ffffff" />
                    <Text style={styles.menuRowText}>Go to Artist</Text>
                  </Pressable>

                  <Pressable
                    activeOpacity={0.55}
                    onPress={() => {
                      closeMenu();
                      Share.share({
                        message: `Listen to "${currentSong.title}" by ${currentSong.artist} on Auravibe: https://auravibe-app.vercel.app`,
                      }).catch(() => {});
                    }}
                    style={styles.menuRow}
                  >
                    <Ionicons name="share-social-outline" size={20} color="#ffffff" />
                    <Text style={styles.menuRowText}>Share Song</Text>
                  </Pressable>
                </View>
              ) : (
                <View style={styles.menuList}>
                  <Pressable
                    activeOpacity={0.55}
                    onPress={() => setPlaylistPickerOpen(false)}
                    style={styles.menuBackRow}
                  >
                    <Ionicons name="chevron-back" size={18} color="rgba(255,255,255,0.8)" />
                    <Text style={styles.menuBackText}>Select Playlist</Text>
                  </Pressable>
                  <ScrollView style={{ maxHeight: 240 }} showsVerticalScrollIndicator={false}>
                    {playlists.length === 0 ? (
                      <Text style={styles.menuEmpty}>No playlists yet. Create one in Library.</Text>
                    ) : (
                      playlists.map((pl) => {
                        const inPl = (pl.songs || []).some(
                          (s) => String(s.id) === String(currentSong.id)
                        );
                        return (
                          <Pressable
                            key={String(pl.id)}
                            activeOpacity={0.55}
                            onPress={() => {
                              if (inPl) removeSongFromPlaylist(pl.id, String(currentSong.id));
                              else addSongToPlaylist(pl.id, currentSong);
                            }}
                            style={styles.menuRow}
                          >
                            <Ionicons
                              name={inPl ? "checkmark-circle" : "musical-notes-outline"}
                              size={20}
                              color={inPl ? "#8467F2" : "rgba(255,255,255,0.8)"}
                            />
                            <Text numberOfLines={1} style={styles.menuRowText}>
                              {pl.name}
                            </Text>
                            <Text style={styles.menuPlCount}>
                              {(pl.songs || []).length}
                            </Text>
                          </Pressable>
                        );
                      })
                    )}
                  </ScrollView>
                </View>
              )}
            </Animated.View>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#080808", overflow: "hidden" },
  depthCloud: {
    position: "absolute",
    top: "38%",
    alignSelf: "center",
    width: 190,
    height: 190,
    borderRadius: 95,
    backgroundColor: "rgba(255, 255, 255, 0.12)",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingBottom: 6,
  },
  headerIconBtn: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
  },
  playerBody: {
    flex: 1,
    justifyContent: "space-between",
    paddingHorizontal: 26,
    paddingTop: 10,
    paddingBottom: 14,
  },
  artWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
  },
  artShadow: {
    width: "100%",
    maxWidth: 326,
    aspectRatio: 1,
    borderRadius: 14,
    shadowColor: "#000",
    shadowOpacity: 0.45,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 12 },
    elevation: 14,
  },
  art: {
    width: "100%",
    height: "100%",
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.14)",
  },
  lowerSection: {
    gap: 14,
    paddingTop: 8,
  },
  artFallback: {
    backgroundColor: "rgba(255,255,255,0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  songTitle: {
    color: "#ffffff",
    fontSize: 22,
    fontWeight: "800",
  },
  songArtist: {
    color: "rgba(255,255,255,0.82)",
    fontSize: 14,
    marginTop: 2,
  },
  favBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(255,255,255,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  scrubberWrap: { marginTop: 0 },
  timeRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 2,
  },
  timeText: {
    color: "rgba(255,255,255,0.72)",
    fontSize: 12,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  ctrlBtn: { padding: 8 },
  bigPlayBtn: {
    width: 64,
    height: 64,
    alignItems: "center",
    justifyContent: "center",
  },
  subBody: {
    flex: 1,
    paddingHorizontal: 22,
    paddingTop: 6,
  },
  miniHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingBottom: 10,
  },
  miniArt: { width: 42, height: 42, borderRadius: 8 },
  miniTitle: { color: "#ffffff", fontSize: 14, fontWeight: "700" },
  miniArtist: { color: "rgba(255,255,255,0.72)", fontSize: 12, marginTop: 2 },
  lyricsPlayBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#ffffff",
    alignItems: "center",
    justifyContent: "center",
  },
  lyricTap: { paddingVertical: 2 },
  lyricLine: {
    color: "#ffffff",
    fontSize: 24,
    fontWeight: "800",
    lineHeight: 32,
    letterSpacing: -0.3,
    textShadowColor: "rgba(0,0,0,0.6)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  lyricLineActive: {
    color: "#ffffff",
    textShadowColor: "rgba(0,0,0,0.75)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  lyricsFadeTop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 28,
  },
  lyricsFadeBottom: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    height: 44,
  },
  plainLyrics: {
    color: "rgba(255,255,255,0.88)",
    fontSize: 19,
    lineHeight: 30,
    fontWeight: "700",
  },
  emptyText: {
    color: "rgba(255,255,255,0.65)",
    fontSize: 14,
    textAlign: "center",
    marginTop: 48,
  },
  queueHeaderRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    paddingTop: 4,
    paddingBottom: 10,
  },
  queueHeading: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "800",
    letterSpacing: -0.2,
  },
  queueCount: {
    color: "rgba(255,255,255,0.58)",
    fontSize: 12,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  queueItem: {
    height: 62,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 6,
    borderRadius: 10,
  },
  queueItemActive: {
    backgroundColor: "rgba(255,255,255,0.09)",
  },
  queueArtWrap: {
    position: "relative",
    width: 46,
    height: 46,
    borderRadius: 9,
    overflow: "hidden",
  },
  queueArt: { width: 46, height: 46, borderRadius: 9 },
  queuePlayingOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.62)",
    alignItems: "center",
    justifyContent: "center",
  },
  queueTitle: { color: "#ffffff", fontSize: 14, fontWeight: "700" },
  queueArtist: { color: "rgba(255,255,255,0.68)", fontSize: 12.5, marginTop: 2 },
  queueDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "rgba(255,255,255,0.1)",
    marginLeft: 64,
  },
  queueDur: {
    color: "rgba(255,255,255,0.6)",
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
  dockWrap: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-evenly",
    paddingHorizontal: 36,
    paddingTop: 8,
  },
  dockIconBtn: {
    width: 44,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  dockIconBtnActive: {
    backgroundColor: "rgba(255,255,255,0.92)",
  },
  singSliderWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 28,
    paddingTop: 2,
    paddingBottom: 2,
  },
  menuBackdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.56)",
  },
  menuSheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "#141414",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.14)",
    paddingHorizontal: 18,
    paddingTop: 10,
  },
  menuGrabber: {
    alignSelf: "center",
    width: 36,
    height: 4,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.28)",
    marginBottom: 14,
  },
  menuHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255,255,255,0.1)",
  },
  menuList: {
    paddingTop: 6,
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 14,
  },
  menuRowText: {
    flex: 1,
    color: "#ffffff",
    fontSize: 15,
    fontWeight: "600",
  },
  menuBackRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 10,
  },
  menuBackText: {
    color: "rgba(255,255,255,0.8)",
    fontSize: 13.5,
    fontWeight: "700",
  },
  menuPlCount: {
    color: "rgba(255,255,255,0.5)",
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
  menuEmpty: {
    color: "rgba(255,255,255,0.6)",
    fontSize: 13,
    textAlign: "center",
    paddingVertical: 18,
  },
});
