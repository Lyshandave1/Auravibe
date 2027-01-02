import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { api, resolveUrl } from "@/lib/api";
import { getMemCache, readCache, writeCache } from "@/lib/cache";
import { prefetchImages } from "@/lib/image-prefetch";
import { useAppTheme } from "@/context/theme-context";
import { useData } from "@/context/data-context";
import { prewarmTracks, usePlayer } from "@/context/player-context";
import { Logo } from "@/components/logo";
import { Tap as Pressable } from "@/components/tap";
import {
  Artist,
  CategoryItem,
  FeaturedSlide,
  FeedData,
  Song,
} from "@/types/api";

interface HeroCarouselProps {
  slides: FeaturedSlide[];
  cardWidth: number;
  accentColor: string;
  mutedColor: string;
  onPlaySlide: (slide: FeaturedSlide) => void;
}

const FeaturedHeroCarousel = React.memo(function FeaturedHeroCarousel({
  slides,
  cardWidth,
  accentColor,
  mutedColor,
  onPlaySlide,
}: HeroCarouselProps) {
  const [heroIdx, setHeroIdx] = useState(0);
  const heroScrollRef = useRef<any>(null);

  useEffect(() => {
    if (slides.length <= 1) return;
    const timer = setInterval(() => {
      setHeroIdx((prev) => {
        const next = (prev + 1) % slides.length;
        heroScrollRef.current?.scrollTo({ x: next * (cardWidth + 12), animated: true });
        return next;
      });
    }, 5000);
    return () => clearInterval(timer);
  }, [slides.length, cardWidth]);

  if (slides.length === 0) return null;

  return (
    <View style={{ marginBottom: 22 }}>
      <ScrollView
        ref={heroScrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        overScrollMode="never"
        decelerationRate="fast"
        snapToInterval={cardWidth + 12}
        snapToAlignment="start"
        onMomentumScrollEnd={(e) => {
          const idx = Math.round(e.nativeEvent.contentOffset.x / (cardWidth + 12));
          if (idx >= 0 && idx < slides.length) setHeroIdx(idx);
        }}
        style={{ marginHorizontal: -16 }}
        contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}
      >
        {slides.map((slide, sIdx) => {
          const slideImg = resolveUrl(
            slide.coverUrl || slide.imageUrl || slide.image || slide.song?.coverUrl
          );
          return (
            <View
              key={`${slide.id || slide.title}-${sIdx}`}
              style={[styles.heroCard, { width: cardWidth }]}
            >
              {slideImg ? (
                <Image
                  source={{ uri: slideImg }}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                  transition={0}
                  blurRadius={26}
                />
              ) : null}
              <LinearGradient
                colors={[
                  "rgba(10,10,10,0.82)",
                  "rgba(10,10,10,0.62)",
                  "rgba(10,10,10,0.88)",
                ]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
              />

              <View style={styles.heroRow}>
                <View style={styles.heroContent}>
                  <Text numberOfLines={1} style={styles.heroBadge}>
                    {(slide.badge || "TRENDING NOW").toUpperCase()}
                  </Text>
                  <Text numberOfLines={2} style={styles.heroTitle}>
                    {slide.title}
                  </Text>
                  <Text numberOfLines={1} style={styles.heroSub}>
                    {slide.artist || slide.subtitle || "Listen now on Auravibe"}
                  </Text>
                  <View style={styles.heroBtns}>
                    <Pressable
                      onPress={() => onPlaySlide(slide)}
                      hitSlop={12}
                      style={[styles.heroPlayBtn, { backgroundColor: accentColor }]}
                    >
                      <Ionicons
                        name="play"
                        size={12}
                        color="#ffffff"
                        style={{ marginLeft: 1 }}
                      />
                      <Text style={styles.heroPlayText}>Play Now</Text>
                    </Pressable>
                  </View>
                </View>

                {slideImg ? (
                  <Pressable onPress={() => onPlaySlide(slide)} style={styles.heroArtWrap}>
                    <Image
                      source={{ uri: slideImg }}
                      style={[styles.heroArt, { backgroundColor: "#1a1a1a" }]}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                      priority="high"
                      transition={0}
                    />
                  </Pressable>
                ) : null}
              </View>
            </View>
          );
        })}
      </ScrollView>

      {slides.length > 1 && (
        <View style={styles.dotsRow}>
          {slides.map((_, i) => (
            <Pressable
              key={i}
              onPress={() => {
                setHeroIdx(i);
                heroScrollRef.current?.scrollTo({
                  x: i * (cardWidth + 12),
                  animated: true,
                });
              }}
              hitSlop={8}
              style={[
                styles.dot,
                {
                  width: i === heroIdx ? 20 : 6,
                  backgroundColor: i === heroIdx ? accentColor : mutedColor,
                  opacity: i === heroIdx ? 1 : 0.35,
                },
              ]}
            />
          ))}
        </View>
      )}
    </View>
  );
});

const EMPTY_SONGS: Song[] = [];
const EMPTY_MIXES: NonNullable<FeedData["mixes"]> = [];

interface QuickPickCardProps {
  song: Song;
  active: boolean;
  fgColor: string;
  mutedColor: string;
  surfaceColor: string;
  surfaceAltColor: string;
  borderColor: string;
  accentColor: string;
  accentSoftColor: string;
  onPress: (song: Song) => void;
  onLongPress: (song: Song) => void;
}

const QuickPickCard = React.memo(function QuickPickCard({
  song,
  active,
  fgColor,
  mutedColor,
  surfaceColor,
  surfaceAltColor,
  borderColor,
  accentColor,
  accentSoftColor,
  onPress,
  onLongPress,
}: QuickPickCardProps) {
  const cover = resolveUrl(song.coverUrl);
  return (
    <View style={{ width: "100%" }}>
      <Pressable
        onPress={() => onPress(song)}
        onLongPress={() => onLongPress(song)}
        style={styles.jumpCard}
      >
        {cover ? (
          <Image
            source={{ uri: cover }}
            style={[styles.jumpImg, { backgroundColor: surfaceAltColor }]}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={0}
          />
        ) : (
          <View style={[styles.jumpImg, { backgroundColor: surfaceAltColor }]} />
        )}
        <View style={styles.jumpMeta}>
          <Text
            numberOfLines={1}
            style={[styles.jumpTitle, { color: active ? accentColor : fgColor }]}
          >
            {song.title}
          </Text>
          <Text numberOfLines={1} style={[styles.jumpArtist, { color: mutedColor }]}>
            {song.artist}
          </Text>
        </View>
      </Pressable>
      <View style={[styles.jumpDivider, { backgroundColor: borderColor }]} />
    </View>
  );
});

interface HomeSongCardProps {
  song: Song;
  active: boolean;
  fgColor: string;
  mutedColor: string;
  surfaceAltColor: string;
  accentColor: string;
  onPress: (song: Song) => void;
  onLongPress: (song: Song) => void;
}

const HomeSongCard = React.memo(function HomeSongCard({
  song,
  active,
  fgColor,
  mutedColor,
  surfaceAltColor,
  accentColor,
  onPress,
  onLongPress,
}: HomeSongCardProps) {
  const cover = resolveUrl(song.coverUrl);
  return (
    <Pressable
      onPress={() => onPress(song)}
      onLongPress={() => onLongPress(song)}
      style={styles.cardSquare}
    >
      {cover ? (
        <Image
          source={{ uri: cover }}
          style={[styles.cardImg, { backgroundColor: surfaceAltColor }]}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={0}
        />
      ) : (
        <View style={[styles.cardImg, { backgroundColor: surfaceAltColor }]} />
      )}
      <Text
        numberOfLines={1}
        style={[styles.cardTitle, { color: active ? accentColor : fgColor }]}
      >
        {song.title}
      </Text>
      <Text numberOfLines={1} style={[styles.cardSub, { color: mutedColor }]}>
        {song.artist}
      </Text>
    </Pressable>
  );
});

export default function HomeScreen() {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const router = useRouter();
  const { history } = useData();
  const { currentSong, playSong, openActionSheet } = usePlayer();

  const [feed, setFeed] = useState<FeedData | null>(() => getMemCache<FeedData>("home_feed"));
  const [slides, setSlides] = useState<FeaturedSlide[]>(
    () => getMemCache<FeaturedSlide[]>("home_slides") || []
  );
  const [topArtists, setTopArtists] = useState<Artist[]>(
    () => getMemCache<Artist[]>("top_artists") || []
  );
  const [categories, setCategories] = useState<CategoryItem[]>(
    () => getMemCache<CategoryItem[]>("categories") || []
  );
  const [loading, setLoading] = useState(() => !getMemCache<FeedData>("home_feed"));
  const [refreshing, setRefreshing] = useState(false);

  const heroCardWidth = Math.max(280, screenWidth - 32);

  const loadHome = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      // 1. Instant hydrate from persistent AsyncStorage cache (~10ms, zero blank screen!)
      const [cFeed, cSlides, cArtists, cCats] = await Promise.all([
        readCache<FeedData>("home_feed"),
        readCache<FeaturedSlide[]>("home_slides"),
        readCache<Artist[]>("top_artists"),
        readCache<CategoryItem[]>("categories"),
      ]);
      if (cFeed) {
        setFeed(cFeed);
        setLoading(false);
      }
      if (cSlides?.length) setSlides(cSlides);
      if (cArtists?.length) setTopArtists(cArtists);
      if (cCats?.length) setCategories(cCats);
    }

    // 2. Non-blocking fast revalidation (do NOT send refresh=true which forces a 15s backend re-scrape!)
    const pFeed = api
      .get<FeedData>("/content/feed", { timeout: 8000 })
      .then((res) => {
        if (res.data) {
          setFeed(res.data);
          writeCache("home_feed", res.data);
          setLoading(false);
          if (res.data.popular?.length) {
            prewarmTracks(res.data.popular.slice(0, 6));
          }
        }
      })
      .catch(() => {});

    const pSlides = api
      .get<FeaturedSlide[]>("/content/featured-slides", { timeout: 8000 })
      .then((res) => {
        if (Array.isArray(res.data)) {
          setSlides(res.data);
          writeCache("home_slides", res.data);
        }
      })
      .catch(() => {});

    const pArtists = api
      .get<Artist[]>("/music/top-artists", { timeout: 8000 })
      .then((res) => {
        if (Array.isArray(res.data)) {
          setTopArtists(res.data);
          writeCache("top_artists", res.data);
        }
      })
      .catch(() => {});

    const pCats = api
      .get<CategoryItem[]>("/content/categories", { timeout: 8000 })
      .then((res) => {
        if (Array.isArray(res.data)) {
          setCategories(res.data);
          writeCache("categories", res.data);
        }
      })
      .catch(() => {});

    // Cap spinner duration at 2.5s max so pull-to-refresh always feels snappy!
    await Promise.race([
      Promise.allSettled([pFeed, pSlides, pArtists, pCats]),
      new Promise((resolve) => setTimeout(resolve, 2500)),
    ]);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    loadHome(false);
  }, [loadHome]);

  const popular = feed?.popular || EMPTY_SONGS;
  const recommended = feed?.recommended || EMPTY_SONGS;
  const freshFinds = feed?.new_releases || EMPTY_SONGS;
  const mixes = feed?.mixes || EMPTY_MIXES;

  // Pre-decode Home covers, artist portraits & category banners into Glide RAM+Disk for 0ms scrolling
  useEffect(() => {
    const urls: Array<string | undefined> = [];
    for (const s of popular.slice(0, 14)) urls.push(s.coverUrl);
    for (const s of recommended.slice(0, 10)) urls.push(s.coverUrl);
    for (const s of freshFinds.slice(0, 10)) urls.push(s.coverUrl);
    for (const m of mixes.slice(0, 8)) urls.push(m.cover || m.songs?.[0]?.coverUrl);
    for (const a of topArtists.slice(0, 12)) urls.push(a.image || a.imageUrl || a.picture || a.coverUrl);
    for (const c of categories.slice(0, 6)) urls.push(c.image || c.imageUrl || c.coverUrl);
    if (urls.length > 0) prefetchImages(urls, 48);
  }, [popular, recommended, freshFinds, mixes, topArtists, categories]);

  // Build Hero Banner slides from REAL original trending songs (never karaoke/tribute covers)
  // so every slide has real vocals and is pre-warmed for instant playback!
  const heroSlides: FeaturedSlide[] = React.useMemo(() => {
    const badges = ["TRENDING NOW", "POP SPOTLIGHT", "FRESH PICK", "FEATURED TRACK"];
    const pool = [...popular, ...freshFinds, ...recommended].filter(
      (s) =>
        s?.id &&
        s.title &&
        s.artist &&
        !/karaoke|instrumental|tribute|r&b hits|pop hits|lullaby/i.test(`${s.title} ${s.artist}`)
    );
    const seen = new Set<string>();
    const picked: FeaturedSlide[] = [];
    for (const s of pool) {
      if (seen.has(String(s.id))) continue;
      seen.add(String(s.id));
      picked.push({
        id: `hero-${s.id}`,
        title: s.title,
        artist: s.artist,
        subtitle: s.album || s.artist,
        badge: badges[picked.length] || "FEATURED",
        coverUrl: s.coverUrl,
        song: s,
      });
      if (picked.length >= 4) break;
    }
    return picked.length > 0 ? picked : slides;
  }, [popular, freshFinds, recommended, slides]);

  const handlePlaySlide = useCallback(
    (slide: FeaturedSlide) => {
      if (slide.song) {
        const queue = popular.length ? popular : [slide.song];
        playSong(slide.song, queue);
        return;
      }
      if (popular[0]) playSong(popular[0], popular);
    },
    [popular, playSong]
  );

  const quickPickOrderRef = useRef<string[]>([]);

  const jumpBackIn: Song[] = React.useMemo(() => {
    const recentSongs = history.map((h) => h.song).filter(Boolean);
    const byId = new Map<string, Song>();
    const pool: Song[] = [];
    for (const s of [...recentSongs, ...popular, ...recommended, ...freshFinds]) {
      if (!s?.id) continue;
      const sid = String(s.id);
      if (byId.has(sid)) continue;
      byId.set(sid, s);
      pool.push(s);
    }

    // Lock the displayed Quick Picks order once populated so tapping a song never teleports it to slot #1
    if (quickPickOrderRef.current.length >= 18) {
      const stable: Song[] = [];
      for (const id of quickPickOrderRef.current) {
        const hit = byId.get(id);
        if (hit) stable.push(hit);
      }
      if (stable.length >= 12) return stable.slice(0, 18);
    }

    const initial = pool.slice(0, 18);
    if (initial.length > 0) {
      quickPickOrderRef.current = initial.map((s) => String(s.id));
    }
    return initial;
  }, [history, popular, recommended, freshFinds]);

  // Pre-warm ALL visible above-the-fold Home tracks (Quick Picks + Hero Slides + Popular)
  // so tapping ANY visible song on Home starts playing instantaneously!
  useEffect(() => {
    const heroSongs = heroSlides.map((s) => s.song).filter(Boolean) as Song[];
    const priority = [...jumpBackIn.slice(0, 6), ...heroSongs, ...popular.slice(0, 4)];
    if (priority.length > 0) {
      prewarmTracks(priority, 12);
    }
  }, [jumpBackIn, heroSlides, popular]);

  // Silently warm the top 4 visible Top Artists into cache so tapping them opens Artist Profile in 0ms
  useEffect(() => {
    if (!topArtists.length) return;
    const t = setTimeout(() => {
      topArtists.slice(0, 4).forEach((artist) => {
        if (!artist?.name) return;
        const key = `artist_${artist.name.toLowerCase()}`;
        if (getMemCache(key)) return;
        api
          .get(`/music/artist/${encodeURIComponent(artist.name)}`, { timeout: 8000 })
          .then((res) => {
            if (res.data) writeCache(key, res.data);
          })
          .catch(() => {});
      });
    }, 500);
    return () => clearTimeout(t);
  }, [topArtists]);

  const jumpBackInRef = useRef<Song[]>(jumpBackIn);
  jumpBackInRef.current = jumpBackIn;

  const handleJumpPress = useCallback(
    (song: Song) => {
      playSong(song, jumpBackInRef.current);
    },
    [playSong]
  );

  // Group into 3-row vertical columns for smooth YouTube Music-style horizontal swiping
  const jumpColumns: Song[][] = React.useMemo(() => {
    const cols: Song[][] = [];
    for (let i = 0; i < jumpBackIn.length; i += 3) {
      cols.push(jumpBackIn.slice(i, i + 3));
    }
    return cols;
  }, [jumpBackIn]);

  const jumpColWidth = Math.max(152, Math.floor((screenWidth - 40) / 2));
  const currentSongId = currentSong ? String(currentSong.id) : "";

  const renderCarousel = (title: string, items: Song[], rightLabel?: string, onRightPress?: () => void) => {
    if (!items.length) return null;
    return (
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.fg }]}>{title}</Text>
          {rightLabel ? (
            <Pressable onPress={onRightPress} hitSlop={8}>
              <Text style={[styles.seeAll, { color: colors.muted }]}>{rightLabel}</Text>
            </Pressable>
          ) : null}
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          overScrollMode="never"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 12 }}
        >
          {items.slice(0, 12).map((song) => (
            <HomeSongCard
              key={String(song.id)}
              song={song}
              active={Boolean(currentSongId && currentSongId === String(song.id))}
              fgColor={colors.fg}
              mutedColor={colors.muted}
              surfaceAltColor={colors.surfaceAlt}
              accentColor={colors.accent}
              onPress={(s) => playSong(s, items)}
              onLongPress={openActionSheet}
            />
          ))}
        </ScrollView>
      </View>
    );
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{
        paddingTop: insets.top + 10,
        paddingHorizontal: 16,
        paddingBottom: insets.bottom + (currentSong ? 132 : 68),
      }}
      showsVerticalScrollIndicator={false}
      overScrollMode="never"
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            quickPickOrderRef.current = [];
            loadHome(true);
          }}
          tintColor={colors.accent}
        />
      }
    >
      {/* Official Auravibe Waveform Logo (No Avatar) */}
      <View style={styles.brandHeader}>
        <Logo size="sm" showTagline />
      </View>

      {loading && !feed && slides.length === 0 ? (
        <View style={{ gap: 14 }}>
          <View style={styles.jumpGrid}>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <View
                key={i}
                style={[styles.jumpCard, { height: 48, backgroundColor: colors.surface, borderColor: colors.border }]}
              />
            ))}
          </View>
          <View style={[styles.heroCard, { backgroundColor: colors.surface }]} />
          <View style={{ flexDirection: "row", gap: 14 }}>
            {[0, 1, 2, 3].map((i) => (
              <View key={i} style={[styles.artistAvatar, { backgroundColor: colors.surface }]} />
            ))}
          </View>
        </View>
      ) : (
        <>
          {/* Swipeable 3-Row Compact Quick Picks (18 real songs, 2 columns visible + swipe left/right) */}
          {jumpColumns.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              overScrollMode="never"
              decelerationRate="fast"
              snapToInterval={jumpColWidth + 8}
              snapToAlignment="start"
              style={{ marginHorizontal: -16, marginBottom: 18 }}
              contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }}
            >
              {jumpColumns.map((col, colIdx) => (
                <View key={`jcol-${colIdx}`} style={{ width: jumpColWidth, gap: 8 }}>
                  {col.map((song) => (
                    <QuickPickCard
                      key={String(song.id)}
                      song={song}
                      active={Boolean(currentSongId && currentSongId === String(song.id))}
                      fgColor={colors.fg}
                      mutedColor={colors.muted}
                      surfaceColor={colors.surface}
                      surfaceAltColor={colors.surfaceAlt}
                      borderColor={colors.border}
                      accentColor={colors.accent}
                      accentSoftColor={colors.accentSoft}
                      onPress={handleJumpPress}
                      onLongPress={openActionSheet}
                    />
                  ))}
                </View>
              ))}
            </ScrollView>
          )}

          {/* Premium Swipeable Featured Hero Carousel (Real pre-warmed trending tracks) */}
          <FeaturedHeroCarousel
            slides={heroSlides}
            cardWidth={heroCardWidth}
            accentColor={colors.accent}
            mutedColor={colors.muted}
            onPlaySlide={handlePlaySlide}
          />

          {/* Top Artists Horizontal Strip */}
          {topArtists.length > 0 && (
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={[styles.sectionTitle, { color: colors.fg }]}>Top Artists</Text>
                <Pressable onPress={() => router.push("/top-artists")}>
                  <Text style={[styles.seeAll, { color: colors.muted }]}>See all ›</Text>
                </Pressable>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 14 }}
              >
                {topArtists.slice(0, 12).map((artist, idx) => {
                  const pic = resolveUrl(
                    artist.image || artist.imageUrl || artist.picture || artist.coverUrl
                  );
                  return (
                    <Pressable
                      key={`${artist.name}-${idx}`}
                      onPress={() =>
                        router.push({ pathname: "/artist/[name]", params: { name: artist.name, image: pic } })
                      }
                      style={styles.artistItem}
                    >
                      {pic ? (
                        <Image
                          source={{ uri: pic }}
                          style={[styles.artistAvatar, { backgroundColor: colors.surfaceAlt }]}
                          contentFit="cover"
                          cachePolicy="memory-disk"
                          transition={0}
                        />
                      ) : (
                        <View
                          style={[
                            styles.artistAvatar,
                            { backgroundColor: colors.surfaceAlt, alignItems: "center", justifyContent: "center" },
                          ]}
                        >
                          <Text style={{ color: colors.fg, fontWeight: "700" }}>
                            {artist.name.slice(0, 2).toUpperCase()}
                          </Text>
                        </View>
                      )}
                      <Text numberOfLines={1} style={[styles.artistName, { color: colors.fg }]}>
                        {artist.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          )}

          {/* Made For You Mixes */}
          {mixes.length > 0 && (
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={[styles.sectionTitle, { color: colors.fg }]}>Made For You</Text>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 12 }}
              >
                {mixes.map((mix) => {
                  const cover = resolveUrl(mix.cover || mix.songs?.[0]?.coverUrl);
                  return (
                    <Pressable
                      key={mix.id}
                      onPress={() =>
                        router.push({ pathname: "/mix/[id]", params: { id: mix.id } })
                      }
                      style={styles.mixCard}
                    >
                      {cover ? (
                        <Image
                          source={{ uri: cover }}
                          style={StyleSheet.absoluteFill}
                          contentFit="cover"
                          cachePolicy="memory-disk"
                          transition={0}
                        />
                      ) : null}
                      <LinearGradient
                        colors={["rgba(0,0,0,0.22)", "rgba(0,0,0,0.85)"]}
                        style={StyleSheet.absoluteFill}
                      />
                      <View style={styles.mixCountBadge}>
                        <Text style={styles.mixCountText}>{mix.songs?.length || 0} songs</Text>
                      </View>
                      <View>
                        <Text numberOfLines={2} style={styles.mixTitle}>
                          {mix.title}
                        </Text>
                        {mix.description ? (
                          <Text numberOfLines={1} style={styles.mixDesc}>
                            {mix.description}
                          </Text>
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          )}

          {/* Popular Right Now, Recommended, Fresh Finds */}
          {renderCarousel("Popular Right Now", popular, "See all ›", () =>
            router.push({ pathname: "/section/[id]", params: { id: "popular" } })
          )}
          {renderCarousel("Recommended", recommended, "See all ›", () =>
            router.push({ pathname: "/section/[id]", params: { id: "recommended" } })
          )}
          {renderCarousel("Fresh Finds", freshFinds, "See all ›", () =>
            router.push({ pathname: "/section/[id]", params: { id: "fresh" } })
          )}

          {/* Categories 2x2 Preview */}
          {categories.length > 0 && (
            <View style={[styles.section, { marginBottom: 0 }]}>
              <View style={styles.sectionHeader}>
                <Text style={[styles.sectionTitle, { color: colors.fg }]}>Categories</Text>
                <Pressable onPress={() => router.push("/(tabs)/search")}>
                  <Text style={[styles.seeAll, { color: colors.muted }]}>See all ›</Text>
                </Pressable>
              </View>
              <View style={styles.catGrid}>
                {categories.slice(0, 4).map((cat, idx) => {
                  const img = resolveUrl(cat.image || cat.imageUrl || cat.coverUrl);
                  return (
                    <Pressable
                      key={`${cat.name}-${idx}`}
                      onPress={() =>
                        router.push({ pathname: "/(tabs)/search", params: { q: cat.name } })
                      }
                      style={[styles.catCard, { backgroundColor: colors.surfaceAlt }]}
                    >
                      {img ? (
                        <Image
                          source={{ uri: img }}
                          style={StyleSheet.absoluteFill}
                          contentFit="cover"
                          cachePolicy="memory-disk"
                          transition={0}
                        />
                      ) : null}
                      <LinearGradient
                        colors={["transparent", "rgba(0,0,0,0.72)"]}
                        style={StyleSheet.absoluteFill}
                      />
                      <Text numberOfLines={1} style={styles.catTitle}>
                        {cat.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          )}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  brandHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 12,
  },
  logoBadge: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  brandTitle: { fontSize: 16, fontWeight: "800", lineHeight: 19 },
  brandSub: { fontSize: 12, lineHeight: 15 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipText: { fontSize: 12, fontWeight: "600" },
  jumpGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 18,
  },
  jumpCard: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 5,
    paddingRight: 4,
    gap: 10,
  },
  jumpImg: { width: 46, height: 46, borderRadius: 9 },
  jumpDivider: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 56,
  },
  jumpMeta: { flex: 1, minWidth: 0, paddingVertical: 2 },
  jumpTitle: { fontSize: 13, fontWeight: "700" },
  jumpArtist: { fontSize: 11.5, marginTop: 1.5 },
  heroCard: {
    borderRadius: 18,
    overflow: "hidden",
    minHeight: 158,
    padding: 16,
    justifyContent: "center",
    backgroundColor: "#111111",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.14)",
  },
  heroRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    zIndex: 2,
  },
  heroContent: { flex: 1, minWidth: 0 },
  heroBadge: {
    color: "rgba(255,255,255,0.68)",
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 1.4,
    marginBottom: 5,
  },
  heroTitle: { color: "#ffffff", fontSize: 20, fontWeight: "800", lineHeight: 24 },
  heroSub: { color: "rgba(255,255,255,0.82)", fontSize: 12, marginTop: 3 },
  heroBtns: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 12 },
  heroPlayBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
  heroPlayText: { color: "#ffffff", fontSize: 12, fontWeight: "700" },
  heroArtWrap: {
    width: 104,
    height: 104,
    borderRadius: 14,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    elevation: 8,
    shadowColor: "#000",
    shadowOpacity: 0.45,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  heroArt: { width: "100%", height: "100%" },
  heroNextBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.16)",
  },
  heroNextText: { color: "#ffffff", fontSize: 12, fontWeight: "600" },
  dotsRow: { flexDirection: "row", justifyContent: "center", gap: 6, marginTop: 10 },
  dot: { height: 6, borderRadius: 3 },
  section: { marginBottom: 26 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  sectionTitle: { fontSize: 19, fontWeight: "800", letterSpacing: -0.3 },
  seeAll: { fontSize: 13, fontWeight: "600" },
  cardSquare: { width: 134 },
  cardImg: { width: 134, height: 134, borderRadius: 12, marginBottom: 7 },
  cardTitle: { fontSize: 13, fontWeight: "700" },
  cardSub: { fontSize: 12, marginTop: 1 },
  artistItem: { width: 88, alignItems: "center" },
  artistAvatar: { width: 80, height: 80, borderRadius: 40, marginBottom: 7 },
  artistName: { fontSize: 12.5, fontWeight: "600", textAlign: "center" },
  mixCard: {
    width: 152,
    height: 142,
    borderRadius: 14,
    overflow: "hidden",
    padding: 12,
    justifyContent: "space-between",
    backgroundColor: "#161616",
  },
  mixCountBadge: {
    alignSelf: "flex-start",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: "rgba(0,0,0,0.48)",
  },
  mixCountText: { color: "#ffffff", fontSize: 11, fontWeight: "700" },
  mixTitle: { color: "#ffffff", fontSize: 14, fontWeight: "800" },
  mixDesc: { color: "rgba(255,255,255,0.8)", fontSize: 11, marginTop: 2 },
  catGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  catCard: {
    width: "48.4%",
    height: 94,
    borderRadius: 14,
    overflow: "hidden",
    padding: 12,
    justifyContent: "flex-end",
  },
  catTitle: { color: "#ffffff", fontSize: 13, fontWeight: "800", zIndex: 2 },
});
