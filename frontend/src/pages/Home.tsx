import { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  api,
  getWithRetry,
  resolveUrl,
  getActiveRegionCode,
  setActiveRegionCode,
  getCachedCategoriesSync,
  fetchStableCategories,
} from "@/lib/api";
import { useData } from "@/context/DataContext";
import { usePlayer } from "@/context/PlayerContext";
import { useLanguage } from "@/context/LanguageContext";
import { Rail } from "@/components/Rail";
import { AlbumCard } from "@/components/cards/AlbumCard";
import { MixCard } from "@/components/cards/MixCard";
import { ArtistCard } from "@/components/cards/ArtistCard";
import { Play, ArrowRight } from "lucide-react";
import { TopArtistsWidget } from "@/components/widgets/TopArtistsWidget";
import { GenresWidget } from "@/components/widgets/GenresWidget";
import { extractSystemTopArtists, prefetchArtistProfile, seedManyArtistPreviews } from "@/lib/artists";
import { prewarmDesktopTracks } from "@/lib/prewarm";
import { Song, FeedData } from "@/types";

interface HeroSlide {
  id: string;
  tag?: string;
  title: string;
  artistCallout?: string;
  description?: string;
  searchTerm?: string;
  cover: string;
  songs?: Song[];
  isPersonal?: boolean;
}

const memoryFeedByRegion = new Map<string, FeedData>();
let eagerFeedPromise: Promise<any> | null =
  typeof window !== "undefined" ? getWithRetry("/music/feed") : null;
const responsiveRailItemClass = (i: number): string =>
  i === 3 ? "sm:hidden md:block" : i === 4 ? "hidden lg:block" : "";

export default function Home() {
  const { history, favorites } = useData();
  const { playCollection } = usePlayer();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const initialRegion = getActiveRegionCode();

  const [feed, setFeed] = useState<FeedData | null>(() => {
    const mem = memoryFeedByRegion.get(initialRegion);
    if (mem?.popular && mem.popular.length >= 35) return mem;
    try {
      localStorage.removeItem("av_home_feed");
      localStorage.removeItem("av_home_feed_v11");
      localStorage.removeItem("av_home_feed_v12");
      localStorage.removeItem(`av_home_feed_v13_${initialRegion}`);
      localStorage.removeItem(`av_home_feed_v14_${initialRegion}`);
      localStorage.removeItem(`av_home_feed_v15_${initialRegion}`);
      localStorage.removeItem(`av_home_feed_v16_${initialRegion}`);
      localStorage.removeItem(`av_home_feed_v17_${initialRegion}`);
      const stored = localStorage.getItem(`av_home_feed_v18_${initialRegion}`);
      if (!stored) return null;
      const parsed = JSON.parse(stored);
      if (parsed?.popular && Array.isArray(parsed.popular) && parsed.popular.length >= 35) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  });
  const [dbFeaturedSlides, setDbFeaturedSlides] = useState<HeroSlide[]>([]);
  const [mobileCategories, setMobileCategories] = useState<any[]>(() =>
    getCachedCategoriesSync().slice(0, 10)
  );

  useEffect(() => {
    const req = eagerFeedPromise || getWithRetry("/music/feed");
    eagerFeedPromise = null;

    req.then((r) => {
      if (!r?.data) return;
      const feedData = r.data?.popular ? r.data : r.data?.mixes?.popular ? r.data.mixes : r.data;
      const resolvedCc = feedData?.region?.countryCode || getActiveRegionCode();
      if (feedData?.region?.countryCode) {
        setActiveRegionCode(feedData.region.countryCode, feedData.region.countryName);
      }
      setFeed(feedData);
      memoryFeedByRegion.set(resolvedCc, feedData);
      if (Array.isArray(feedData?.top_artists)) {
        seedManyArtistPreviews(feedData.top_artists);
      }
      // Pre-warm visible Home songs & top 4 artists for 0ms navigation and ~9ms playback
      const initialSongs: Song[] = [
        ...(Array.isArray(feedData?.popular) ? feedData.popular.slice(0, 6) : []),
        ...(Array.isArray(feedData?.new_releases) ? feedData.new_releases.slice(0, 4) : []),
      ];
      if (initialSongs.length > 0) prewarmDesktopTracks(initialSongs, 10);
      setTimeout(() => {
        const artistsToWarm = Array.isArray(feedData?.top_artists) ? feedData.top_artists : [];
        artistsToWarm.slice(0, 4).forEach((a: any) => {
          if (a?.name) prefetchArtistProfile(a.name);
        });
      }, 450);
      try {
        localStorage.setItem(`av_home_feed_v18_${resolvedCc}`, JSON.stringify(feedData));
      } catch {}
    });

    fetchStableCategories().then((cats) => {
      if (cats.length > 0) setMobileCategories(cats.slice(0, 10));
    });

    getWithRetry("/music/featured")
      .then((r) => {
        if (r && Array.isArray(r.data) && r.data.length > 0) {
          const normalized = r.data.map((s: any) => ({
            id: s.id,
            tag: s.tag || s.badge || "FEATURED",
            title: s.title,
            artistCallout: s.artistCallout || s.subtitle || "",
            description: s.description || s.subtitle || "",
            searchTerm: s.searchTerm || s.actionUrl || s.title,
            cover: s.cover || s.imageUrl || "",
          }));
          setDbFeaturedSlides(normalized);
        }
      })
      .catch(() => {});
  }, []);

  const safeHistory = useMemo(() => (Array.isArray(history) ? history : []), [history]);
  const safeFavorites = useMemo(() => (Array.isArray(favorites) ? favorites : []), [favorites]);

  const mostPlayedSongs = useMemo<Song[]>(() => {
    if (safeHistory.length > 0) {
      const countMap = new Map<string, number>();
      const songMap = new Map<string, Song>();
      for (const h of safeHistory) {
        if (h?.song?.id) {
          countMap.set(h.song.id, (countMap.get(h.song.id) || 0) + 1);
          if (!songMap.has(h.song.id)) songMap.set(h.song.id, h.song);
        }
      }
      const sorted = Array.from(songMap.values()).sort(
        (a, b) => (countMap.get(b.id) || 0) - (countMap.get(a.id) || 0)
      );
      if (sorted.length > 0) {
        return sorted.slice(0, 10);
      }
    }
    if (feed?.popular && Array.isArray(feed.popular) && feed.popular.length > 0) {
      return feed.popular.slice(0, 10);
    }
    return [];
  }, [safeHistory, feed?.popular]);

  const [featuredIdx, setFeaturedIdx] = useState(0);
  const [isHovered, setIsHovered] = useState(false);

  const heroSlides = useMemo<HeroSlide[]>(() => {
    // 1. Showcase top popular / trending tracks with real album covers
    if (feed?.popular && feed.popular.length > 0) {
      return feed.popular.slice(0, 5).map((song, i) => ({
        id: `popular_hero_${song.id}_${i}`,
        tag: i === 0 ? "FEATURED TRACK" : "TRENDING NOW",
        title: song.title,
        artistCallout: song.artist,
        description: song.album
          ? `From the album "${song.album}" • Listen now on Auravibe`
          : `By ${song.artist} • Listen now on Auravibe`,
        searchTerm: `${song.artist} ${song.title}`,
        cover: song.coverUrl,
        songs: [song, ...feed.popular.filter((s) => s.id !== song.id)],
        isPersonal: false,
      }));
    }

    // 2. Fallback to database featured slides
    return dbFeaturedSlides;
  }, [feed, dbFeaturedSlides]);

  useEffect(() => {
    if (isHovered || heroSlides.length <= 1) return;
    const interval = setInterval(() => {
      setFeaturedIdx((prev) => (prev + 1) % heroSlides.length);
    }, 5500);
    return () => clearInterval(interval);
  }, [heroSlides.length, isHovered]);

  const currentHero = heroSlides[featuredIdx] || heroSlides[0];

  const handleHeroPlay = async (slide: HeroSlide) => {
    if (slide.songs && slide.songs.length > 0) {
      playCollection(slide.songs, 0, false);
      return;
    }
    try {
      const res = await api.get("/music/search", {
        params: { q: slide.searchTerm || slide.title },
      });
      if (res.data?.songs?.length > 0) {
        playCollection(res.data.songs, 0, false);
      } else if (feed?.popular && feed.popular.length > 0) {
        playCollection(feed.popular, 0, false);
      }
    } catch {
      if (feed?.popular && feed.popular.length > 0) playCollection(feed.popular, 0, false);
    }
  };

  const topArtists = useMemo(() => {
    const safeArtists = Array.isArray(feed?.top_artists) ? feed.top_artists : [];
    return extractSystemTopArtists(safeArtists, safeHistory, safeFavorites, feed).slice(0, 8);
  }, [feed, safeHistory, safeFavorites]);

  return (
    <div data-testid="home-page" className="w-full">
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] 2xl:grid-cols-[minmax(0,1fr)_356px] gap-6 lg:gap-8 items-start">
        {/* Left / Main Feed Column */}
        <div className="min-w-0 space-y-10">
          {/* First-Load Instant Skeletons (never show a blank screen while feed warms up) */}
          {!currentHero && !feed && (
            <div className="space-y-10" data-testid="home-loading-skeleton">
              <div className="w-full rounded-2xl md:rounded-3xl border border-border/40 bg-card/50 animate-pulse min-h-[250px] sm:min-h-[310px] md:min-h-[420px]" />
              {[0, 1].map((railIdx) => (
                <div key={railIdx} className="space-y-4">
                  <div className="h-6 w-44 rounded-lg bg-card/60 animate-pulse" />
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <div key={i} className={`space-y-2.5 ${responsiveRailItemClass(i)}`}>
                        <div className="aspect-square rounded-2xl bg-card/50 border border-border/30 animate-pulse" />
                        <div className="h-3.5 w-3/4 rounded bg-card/50 animate-pulse" />
                        <div className="h-3 w-1/2 rounded bg-card/40 animate-pulse" />
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Featured Hero Banner */}
          {currentHero && (
            <div
              className="relative w-full rounded-2xl md:rounded-3xl overflow-hidden border border-border/60 shadow-xl bg-card transition-all duration-500 min-h-[250px] sm:min-h-[310px] md:min-h-[420px] flex flex-col justify-end"
              onMouseEnter={() => setIsHovered(true)}
              onMouseLeave={() => setIsHovered(false)}
              data-testid="home-hero-banner"
            >
              <div className="absolute inset-0 overflow-hidden">
                {/* Ambient Blurred Artwork Backdrop */}
                <img
                  src={resolveUrl(currentHero.cover)}
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 w-full h-full object-cover filter blur-3xl scale-125 opacity-40 contrast-125 brightness-75"
                />
                {/* Sharp Background Layer */}
                <img
                  src={resolveUrl(currentHero.cover)}
                  alt={currentHero.title}
                  className="w-full h-full object-cover object-[center_35%] filter brightness-[0.70] contrast-[1.05] transition-all duration-700 hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-background via-background/70 to-background/20" />
                <div className="absolute inset-0 bg-gradient-to-r from-background/95 via-background/75 to-transparent" />
              </div>

              {/* Floating Album Art Preview on Right for Desktop */}
              <div className="hidden md:flex absolute right-8 top-1/2 -translate-y-1/2 md:right-10 lg:right-12 z-10 pointer-events-none">
                <div className="relative group/cover rounded-2xl overflow-hidden shadow-[0_20px_50px_rgba(0,0,0,0.65)] border border-white/15 w-40 h-40 lg:w-52 lg:h-52 xl:w-56 xl:h-56 transform hover:rotate-1 hover:scale-105 transition-transform duration-500">
                  <img
                    src={resolveUrl(currentHero.cover)}
                    alt={currentHero.title}
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>

              <div className="relative z-10 h-full flex flex-col justify-between p-4 sm:p-6 md:p-10 md:pr-56 lg:pr-72 max-w-3xl">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
                    {currentHero.tag || "FEATURED"}
                  </span>
                  <h1 className="font-display text-2xl sm:text-3xl md:text-4xl lg:text-5xl font-extrabold tracking-tight text-foreground mt-1.5 sm:mt-2 max-w-xl leading-[1.12] line-clamp-3">
                    {currentHero.title}
                  </h1>
                  {currentHero.artistCallout && (
                    <p className="text-primary font-semibold text-xs sm:text-sm mt-1.5 sm:mt-2 tracking-wide">
                      {currentHero.artistCallout}
                    </p>
                  )}
                  <p className="text-foreground/85 mt-1.5 sm:mt-2 text-xs sm:text-sm md:text-base max-w-lg line-clamp-2 leading-relaxed">
                    {currentHero.description}
                  </p>
                </div>

                <div className="pt-3.5 sm:pt-6 space-y-2.5 sm:space-y-4">
                  <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                    <button
                      onClick={() => handleHeroPlay(currentHero)}
                      className="flex items-center gap-2 sm:gap-2.5 bg-primary text-primary-foreground font-semibold text-xs sm:text-sm px-4 sm:px-6 py-2 sm:py-3 rounded-full shadow-none hover:-translate-y-[1px] active:scale-[0.98] transition-all cursor-pointer"
                      data-testid="home-featured-play"
                    >
                      <Play size={16} className="fill-current" /> {t("play_now", "Play Now")}
                    </button>

                    <button
                      onClick={() =>
                        navigate(
                          currentHero.isPersonal
                            ? "/library?tab=recent"
                            : currentHero.searchTerm
                              ? `/search?q=${encodeURIComponent(currentHero.searchTerm)}`
                              : "/search"
                        )
                      }
                      className="flex items-center gap-2 text-foreground font-medium text-xs sm:text-sm px-4 sm:px-5 py-2 sm:py-3 rounded-full border border-border/80 bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 hover:border-border transition-all cursor-pointer"
                    >
                      {currentHero.isPersonal
                        ? t("view_all_recent", "View Library")
                        : t("browse_all", "Browse All")}{" "}
                      <ArrowRight size={14} />
                    </button>
                  </div>

                  {heroSlides.length > 1 && (
                    <div
                      className="flex items-center gap-1.5 pt-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {heroSlides.map((_, idx) => (
                        <button
                          key={idx}
                          onClick={() => setFeaturedIdx(idx)}
                          className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                            idx === featuredIdx
                              ? "w-4 bg-primary"
                              : "w-1.5 bg-muted-foreground/30 hover:bg-muted-foreground/60"
                          }`}
                          aria-label={`Slide ${idx + 1}`}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Top Artists - Prominently featured near the top for mobile & tablet */}
          {topArtists.length > 0 && (
            <div className="block xl:hidden mb-10" data-testid="rail-top-artists-mobile">
              <div className="flex items-center justify-between mb-4 pr-1">
                <h2 className="font-display text-2xl font-bold tracking-tight text-foreground">
                  {t("top_artists", "Top Artists")}
                </h2>
                <button
                  onClick={() => navigate("/section/top-artists")}
                  className="text-xs font-medium text-muted-foreground hover:text-foreground flex items-center gap-0.5 transition-colors cursor-pointer"
                >
                  {t("see_all", "See all")} <ArrowRight size={13} />
                </button>
              </div>
              <div className="flex gap-3.5 sm:gap-4 overflow-x-auto scrollbar-hide pb-2 -mx-1 px-1">
                {topArtists.map((artist, idx) => (
                  <ArtistCard
                    key={artist.name}
                    artist={artist}
                    compactCarousel
                    testid={`top-artist-mobile-${idx}`}
                    onClick={() => navigate(`/artist/${encodeURIComponent(artist.name)}`)}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Mobile & Tablet Localized Categories Strip */}
          {mobileCategories.length > 0 && (
            <div className="block xl:hidden mb-8" data-testid="rail-categories-mobile">
              <div className="flex items-center justify-between mb-3.5 pr-1">
                <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-foreground">
                  {t("categories", "Categories")}
                </h2>
                <button
                  onClick={() => navigate("/search")}
                  className="text-xs font-medium text-muted-foreground hover:text-foreground flex items-center gap-0.5 transition-colors cursor-pointer py-1 touch-manipulation"
                >
                  {t("see_all", "See all")} <ArrowRight size={13} />
                </button>
              </div>
              <div className="flex gap-3 overflow-x-auto scrollbar-hide pb-2 -mx-1 px-1">
                {mobileCategories.map((cat) => (
                  <button
                    key={cat.name}
                    onClick={() => navigate(`/search?q=${encodeURIComponent(cat.name)}`)}
                    className={`group relative w-[144px] sm:w-[164px] h-[88px] sm:h-[96px] shrink-0 rounded-xl overflow-hidden text-left text-white bg-gradient-to-br ${
                      cat.color || "from-rose-600 to-purple-700"
                    } active:scale-[0.98] transition-transform cursor-pointer touch-manipulation`}
                  >
                    {cat.coverUrl && (
                      <img
                        src={cat.coverUrl}
                        alt={cat.name}
                        loading="lazy"
                        decoding="async"
                        onError={(e) => {
                          (e.currentTarget as HTMLElement).style.display = "none";
                        }}
                        className="absolute inset-0 w-full h-full object-cover object-[center_22%]"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/15" />
                    <div className="absolute inset-x-0 bottom-0 p-2.5 z-10">
                      <span className="font-display text-xs sm:text-sm font-bold leading-tight line-clamp-2 block [text-shadow:0_1px_5px_rgba(0,0,0,0.85)]">
                        {cat.name}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Most Played */}
          {mostPlayedSongs.length > 0 && (
            <Rail
              title={t("most_played", "Most Played")}
              subtitle={
                history && history.length > 0
                  ? t("most_played_subtitle", "Your heavy rotation on repeat")
                  : t("most_played_global_subtitle", "Top streamed chart hits")
              }
              seeAllHref="/section/most-played"
              testid="rail-most-played"
            >
              {mostPlayedSongs.slice(0, 5).map((s, i) => (
                <AlbumCard
                  key={`most-played-${s.id}-${i}`}
                  song={s}
                  list={mostPlayedSongs}
                  index={i}
                  testid={`most-played-card-${i}`}
                  className={responsiveRailItemClass(i)}
                />
              ))}
            </Rail>
          )}

          {/* Made For You */}
          {feed?.mixes && feed.mixes.length > 0 && (
            <Rail
              title={t("made_for_you", "Made For You")}
              subtitle={t("mixes_subtitle", "Mixes tailored to your taste")}
              seeAllHref="/section/made-for-you"
              testid="rail-mixes"
            >
              {feed.mixes.slice(0, 5).map((m, i) => (
                <MixCard
                  key={m.id}
                  mix={m}
                  testid={`mix-${m.id}`}
                  className={responsiveRailItemClass(i)}
                />
              ))}
            </Rail>
          )}

          {/* Popular Right Now */}
          {feed?.popular && feed.popular.length > 0 && (
            <Rail
              title={t("popular_right_now", "Popular Right Now")}
              seeAllHref="/section/popular"
              testid="rail-popular"
            >
              {feed.popular.slice(0, 5).map((s, i) => (
                <AlbumCard
                  key={s.id}
                  song={s}
                  list={feed.popular}
                  index={i}
                  testid={`popular-card-${i}`}
                  className={responsiveRailItemClass(i)}
                />
              ))}
            </Rail>
          )}

          {/* Recommended */}
          {feed?.recommended && feed.recommended.length > 0 && (
            <Rail
              title={t("recommended", "Recommended")}
              seeAllHref="/section/recommended"
              testid="rail-recommended"
            >
              {feed.recommended.slice(0, 5).map((s, i) => (
                <AlbumCard
                  key={s.id}
                  song={s}
                  list={feed.recommended}
                  index={i}
                  testid={`recommended-card-${i}`}
                  className={responsiveRailItemClass(i)}
                />
              ))}
            </Rail>
          )}

          {/* Fresh Finds */}
          {feed?.new_releases && feed.new_releases.length > 0 && (
            <Rail
              title={t("fresh_finds", "Fresh Finds")}
              seeAllHref="/section/new"
              testid="rail-new"
            >
              {feed.new_releases.slice(0, 5).map((s, i) => (
                <AlbumCard
                  key={s.id}
                  song={s}
                  list={feed.new_releases}
                  index={i}
                  testid={`new-card-${i}`}
                  className={responsiveRailItemClass(i)}
                />
              ))}
            </Rail>
          )}
        </div>

        {/* Right Sidebar Widgets on Desktop */}
        <div className="space-y-6 hidden xl:block">
          <TopArtistsWidget feed={feed} />
          <GenresWidget feed={feed} />
        </div>
      </div>
    </div>
  );
}
