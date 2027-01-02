import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import Slider from "@react-native-community/slider";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { usePlayer, usePlayerProgress } from "@/context/player-context";
import { useData } from "@/context/data-context";
import { useAuth } from "@/context/auth-context";
import { useAppSheet } from "@/context/sheet-context";
import { Tap as Pressable } from "@/components/tap";
import { formatDuration, resolveUrl } from "@/lib/api";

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
        minimumTrackTintColor="#f43f5e"
        maximumTrackTintColor="rgba(255,255,255,0.28)"
        thumbTintColor="#f43f5e"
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
    playSong,
  } = usePlayer();
  const { favoriteIds, toggleFavorite } = useData();
  const { user, signInWithGoogle } = useAuth();
  const { showSheet } = useAppSheet();

  const [mode, setMode] = useState<"player" | "lyrics" | "queue">("player");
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

  if (!currentSong) return null;

  const isFav = favoriteIds.has(String(currentSong.id));
  const cover = resolveUrl(currentSong.coverUrl);

  const openArtist = () => {
    setNowPlayingOpen(false);
    router.push({ pathname: "/artist/[name]", params: { name: currentSong.artist } });
  };

  return (
    <Modal
      visible={nowPlayingOpen}
      animationType="slide"
      presentationStyle="fullScreen"
      statusBarTranslucent
      onRequestClose={() => setNowPlayingOpen(false)}
    >
      <View style={styles.root}>
        {/* 60fps GPU-Animated Liquid Background + Adaptive Dark Readability Scrim */}
        <AnimatedNowPlayingBg cover={cover} />

        {/* Clean Header (Minimize + Centered NOW PLAYING, edge-to-edge behind status bar) */}
        <View style={[styles.header, { paddingTop: Math.max(12, insets.top + 4) }]}>
          <Pressable
            onPress={() => setNowPlayingOpen(false)}
            style={styles.circleBtn}
            hitSlop={10}
          >
            <Ionicons name="chevron-down" size={22} color="#ffffff" />
          </Pressable>
          <Text style={styles.headerTitle}>NOW PLAYING</Text>
          <View style={styles.spacer} />
        </View>

        {/* MODE 1: PLAYER */}
        {mode === "player" && (
          <View style={styles.playerBody}>
            <View style={styles.artWrap}>
              {cover ? (
                <Image source={{ uri: cover }} style={styles.art} contentFit="cover" />
              ) : (
                <View style={[styles.art, styles.artFallback]}>
                  <Ionicons name="musical-notes" size={64} color="rgba(255,255,255,0.45)" />
                </View>
              )}
            </View>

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
              >
                <Ionicons
                  name={isFav ? "star" : "star-outline"}
                  size={24}
                  color={isFav ? "#f43f5e" : "rgba(255,255,255,0.75)"}
                />
              </Pressable>
            </View>

            <NowPlayingScrubber seekTo={seekTo} />

            <View style={styles.controlsRow}>
              <Pressable onPress={toggleShuffle} style={styles.ctrlBtn} hitSlop={8}>
                <Ionicons
                  name="shuffle"
                  size={22}
                  color={shuffle ? "#f43f5e" : "rgba(255,255,255,0.72)"}
                />
              </Pressable>

              <Pressable onPress={prevSong} style={styles.ctrlBtn} hitSlop={8}>
                <Ionicons name="play-skip-back" size={30} color="#ffffff" />
              </Pressable>

              <Pressable onPress={togglePlayPause} style={styles.bigPlayBtn}>
                {isBuffering && !isPlaying ? (
                  <ActivityIndicator size="small" color="#080808" />
                ) : (
                  <Ionicons
                    name={isPlaying ? "pause" : "play"}
                    size={30}
                    color="#080808"
                    style={!isPlaying ? { marginLeft: 3 } : undefined}
                  />
                )}
              </Pressable>

              <Pressable onPress={nextSong} style={styles.ctrlBtn} hitSlop={8}>
                <Ionicons name="play-skip-forward" size={30} color="#ffffff" />
              </Pressable>

              <Pressable onPress={cycleRepeat} style={styles.ctrlBtn} hitSlop={8}>
                <View style={{ position: "relative" }}>
                  <Ionicons
                    name="repeat"
                    size={22}
                    color={repeat !== "off" ? "#f43f5e" : "rgba(255,255,255,0.72)"}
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
                        backgroundColor: "#f43f5e",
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
        )}

        {/* MODE 2: SYNCED LYRICS (Apple Music / Desktop Auravibe style) */}
        {mode === "lyrics" && (
          <View style={styles.subBody}>
            <View style={styles.miniHeader}>
              {cover ? <Image source={{ uri: cover }} style={styles.miniArt} contentFit="cover" /> : null}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={styles.miniTitle}>
                  {currentSong.title}
                </Text>
                <Text numberOfLines={1} style={styles.miniArtist}>
                  {currentSong.artist}
                </Text>
              </View>
            </View>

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

        {/* MODE 3: UP NEXT QUEUE */}
        {mode === "queue" && (
          <View style={styles.subBody}>
            <Text style={styles.queueHeading}>UP NEXT · {queue.length} SONGS</Text>
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{ paddingVertical: 10, gap: 8 }}
              showsVerticalScrollIndicator={false}
            >
              {queue.map((song, idx) => {
                const isCurrent = idx === currentIndex;
                const sCover = resolveUrl(song.coverUrl);
                return (
                  <Pressable
                    key={`${song.id}-${idx}`}
                    onPress={() => {
                      playSong(song, queue);
                      setMode("player");
                    }}
                    style={[
                      styles.queueItem,
                      isCurrent && { borderColor: "#f43f5e", backgroundColor: "rgba(244,63,94,0.18)" },
                    ]}
                  >
                    {sCover ? (
                      <Image source={{ uri: sCover }} style={styles.miniArt} />
                    ) : (
                      <View style={[styles.miniArt, { backgroundColor: "rgba(255,255,255,0.12)" }]} />
                    )}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        numberOfLines={1}
                        style={[styles.miniTitle, isCurrent && { color: "#fb7185" }]}
                      >
                        {song.title}
                      </Text>
                      <Text numberOfLines={1} style={styles.miniArtist}>
                        {song.artist}
                      </Text>
                    </View>
                    <Text style={styles.queueDur}>{formatDuration(song.duration)}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* 3-Tab Bottom Dock (Player | Lyrics | Up Next) */}
        <View style={[styles.dockWrap, { paddingBottom: Math.max(20, insets.bottom + 12) }]}>
          <View style={styles.dock}>
            {(["player", "lyrics", "queue"] as const).map((tabKey) => {
              const active = mode === tabKey;
              const label = tabKey === "player" ? "Player" : tabKey === "lyrics" ? "Lyrics" : "Up Next";
              return (
                <Pressable
                  key={tabKey}
                  activeOpacity={0.5}
                  hitSlop={{ top: 10, bottom: 14, left: 2, right: 2 }}
                  onPress={() => setMode(tabKey)}
                  style={[styles.dockBtn, active && styles.dockBtnActive]}
                >
                  <Text style={[styles.dockLabel, active && styles.dockLabelActive]}>
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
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
    paddingHorizontal: 20,
    paddingBottom: 10,
  },
  circleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    color: "rgba(255,255,255,0.78)",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1.6,
  },
  spacer: { width: 38, height: 38 },
  playerBody: {
    flex: 1,
    justifyContent: "space-between",
    paddingHorizontal: 24,
    paddingTop: 8,
    paddingBottom: 12,
  },
  artWrap: { alignItems: "center", justifyContent: "center" },
  art: {
    width: 284,
    height: 284,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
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
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  scrubberWrap: { marginTop: 4 },
  timeRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 2,
  },
  timeText: {
    color: "rgba(255,255,255,0.82)",
    fontSize: 12,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  controlsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 6,
  },
  ctrlBtn: { padding: 8 },
  bigPlayBtn: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: "#ffffff",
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
  queueHeading: {
    color: "rgba(255,255,255,0.72)",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1.1,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.14)",
  },
  queueItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.12)",
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  queueDur: {
    color: "rgba(255,255,255,0.68)",
    fontSize: 12,
    fontVariant: ["tabular-nums"],
  },
  dockWrap: { paddingHorizontal: 24, paddingTop: 10 },
  dock: {
    flexDirection: "row",
    gap: 6,
    padding: 5,
    borderRadius: 16,
    backgroundColor: "rgba(0,0,0,0.42)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.15)",
  },
  dockBtn: {
    flex: 1,
    minHeight: 44,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  dockBtnActive: { backgroundColor: "#ffffff" },
  dockLabel: { color: "rgba(255,255,255,0.85)", fontSize: 13, fontWeight: "700" },
  dockLabelActive: { color: "#080808" },
});
