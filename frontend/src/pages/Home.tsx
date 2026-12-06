import React, { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { api, resolveUrl } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { usePlayer } from "@/context/PlayerContext";
import { useLanguage } from "@/context/LanguageContext";
import { Rail } from "@/components/Rail";
import { AlbumCard } from "@/components/cards/AlbumCard";
import { MixCard } from "@/components/cards/MixCard";
import { ArtistCard } from "@/components/cards/ArtistCard";
import { Play, Loader2, ArrowRight } from "lucide-react";
import { TopArtistsWidget } from "@/components/widgets/TopArtistsWidget";
import { GenresWidget } from "@/components/widgets/GenresWidget";
import { extractSystemTopArtists } from "@/lib/artists";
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

let memoryFeed: FeedData | null = null;

export default function Home() {
  const { user } = useAuth();
  const { history, favorites, settings } = useData();
  const { playCollection } = usePlayer();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [feed, setFeed] = useState<FeedData | null>(() => {
    if (memoryFeed?.popular && memoryFeed.popular.length > 0) return memoryFeed;
    try {
      const stored = localStorage.getItem("av_home_feed");
      if (!stored) return null;
      const parsed = JSON.parse(stored);
      if (parsed?.popular && Array.isArray(parsed.popular) && parsed.popular.length > 0) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(!feed && !memoryFeed);

  const isPersonalizedEnabled = settings?.personalized !== false;

  const [dbFeaturedSlides, setDbFeaturedSlides] = useState<HeroSlide[]>([]);

  useEffect(() => {
    api
      .get("/music/feed")
      .then((r) => {
        const feedData = r.data?.popular ? r.data : r.data?.mixes?.popular ? r.data.mixes : r.data;
        setFeed(feedData);
        memoryFeed = feedData;
        try {
          localStorage.setItem("av_home_feed", JSON.stringify(feedData));
        } catch {}
      })
      .catch(() => {})
      .finally(() => setLoading(false));

    api
      .get("/music/featured")
      .then((r) => {
        if (Array.isArray(r.data) && r.data.length > 0) {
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

  const recentSongs = useMemo<Song[]>(() => {
    const list: Song[] = [];
    const seen = new Set<string>();
    for (const h of safeHistory) {
      if (h?.song?.id && !seen.has(h.song.id)) {
        seen.add(h.song.id);
        list.push(h.song);
      }
      if (list.length >= 12) break;
    }
    return list;
  }, [safeHistory]);

  const userHeavyRotation = useMemo<HeroSlide | null>(() => {
    if (!isPersonalizedEnabled || safeHistory.length === 0) return null;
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
    if (sorted.length === 0) return null;
    return {
      id: "personal_heavy_rotation",
      tag: "🔥 YOUR HEAVY ROTATION",
      title: `${user?.name?.split(" ")[0] || "Your"} Heavy Rotation`,
      artistCallout: "Most Played Hits",
      description: `Your top played tracks on repeat • ${sorted.length} songs`,
      cover: sorted[0]?.coverUrl || "",
      songs: sorted,
      isPersonal: true,
    };
  }, [safeHistory, user, isPersonalizedEnabled]);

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
    // 1. Prioritize user's Recently Played songs in the Hero Banner
    if (recentSongs.length > 0) {
      return recentSongs.slice(0, 5).map((song, i) => ({
        id: `recent_hero_${song.id}_${i}`,
        tag: i === 0 ? "RECENTLY PLAYED" : "JUMP BACK IN",
        title: song.title,
        artistCallout: song.artist,
        description: song.album
          ? `From the album "${song.album}" • Pick up where you left off`
          : `By ${song.artist} • Pick up where you left off`,
        searchTerm: `${song.artist} ${song.title}`,
        cover: song.coverUrl,
        songs: [song, ...recentSongs.filter((s) => s.id !== song.id)],
        isPersonal: true,
      }));
    }

    // 2. If user hasn't played anything yet, showcase top popular tracks with their real album covers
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

    // 3. Fallback to database featured slides
    return dbFeaturedSlides;
  }, [recentSongs, feed, dbFeaturedSlides]);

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

  if (loading) {
    return (
      <div className="flex items-center justify-center py-40">
        <Loader2 className="animate-spin text-primary" size={32} />
      </div>
    );
  }

  return (
    <div data-testid="home-page" className="w-full">
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_320px] gap-8 items-start">
        {/* Left / Main Feed Column */}
        <div className="min-w-0 space-y-10">
          {/* Featured Hero Banner */}
          {currentHero && (
            <div
              className="relative w-full rounded-3xl overflow-hidden border border-border/60 shadow-xl bg-card transition-all duration-500 min-h-[360px] md:min-h-[420px] flex flex-col justify-end"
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
                <div className="absolute inset-0 bg-gradient-to-t from-background via-background/60 to-transparent" />
                <div className="absolute inset-0 bg-gradient-to-r from-background/95 via-background/60 to-transparent" />
              </div>

              {/* Floating Album Art Preview on Right for Desktop */}
              <div className="hidden md:flex absolute right-8 top-1/2 -translate-y-1/2 md:right-12 z-10 pointer-events-none">
                <div className="relative group/cover rounded-2xl overflow-hidden shadow-[0_20px_50px_rgba(0,0,0,0.65)] border border-white/10 w-44 h-44 lg:w-56 lg:h-56 transform hover:rotate-1 hover:scale-105 transition-transform duration-500">
                  <img
                    src={resolveUrl(currentHero.cover)}
                    alt={currentHero.title}
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>

              <div className="relative z-10 h-full flex flex-col justify-between p-6 md:p-10 max-w-2xl">
                <div>
                  <span className="text-[11px] font-mono font-bold uppercase tracking-[0.2em] text-primary">
                    {currentHero.tag || "FEATURED"}
                  </span>
                  <h1 className="font-display text-3xl sm:text-4xl md:text-5xl font-extrabold tracking-tight text-foreground mt-2 max-w-lg leading-[1.1]">
                    {currentHero.title}
                  </h1>
                  {currentHero.artistCallout && (
                    <p className="text-primary/90 font-mono text-xs font-semibold mt-2 tracking-wide">
                      {currentHero.artistCallout}
                    </p>
                  )}
                  <p className="text-muted-foreground mt-2 text-sm md:text-base max-w-md line-clamp-2">
                    {currentHero.description}
                  </p>
                </div>

                <div className="pt-6 space-y-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      onClick={() => handleHeroPlay(currentHero)}
                      className="flex items-center gap-2.5 bg-primary text-primary-foreground font-semibold text-sm px-6 py-3 rounded-full shadow-none hover:-translate-y-[1px] active:scale-[0.98] transition-all cursor-pointer"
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
                      className="flex items-center gap-2 text-foreground font-medium text-sm px-5 py-3 rounded-full border border-border/80 bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 hover:border-border transition-all cursor-pointer"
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
              <div className="flex gap-4 overflow-x-auto scrollbar-hide pb-2 -mx-1 px-1">
                {topArtists.map((artist, idx) => (
                  <ArtistCard
                    key={artist.name}
                    artist={artist}
                    testid={`top-artist-mobile-${idx}`}
                    onClick={() => navigate(`/artist/${encodeURIComponent(artist.name)}`)}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Recently Played */}
          {recentSongs.length > 0 && (
            <Rail
              title={t("recently_played", "Recently Played")}
              seeAllHref="/library?tab=recent"
              testid="rail-recent"
            >
              {recentSongs.slice(0, 5).map((s, i) => (
                <AlbumCard
                  key={s.id}
                  song={s}
                  list={recentSongs}
                  index={i}
                  testid={`recent-card-${i}`}
                  className={i === 4 ? "hidden lg:block" : ""}
                />
              ))}
            </Rail>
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
                  className={i === 4 ? "hidden lg:block" : ""}
                />
              ))}
            </Rail>
          )}

          {/* Made For You */}
          {feed?.mixes && feed.mixes.length > 0 && (
            <Rail
              title={t("made_for_you", "Made For You")}
              subtitle={t("mixes_subtitle", "Mixes tailored to your taste")}
              seeAllHref="/search"
              testid="rail-mixes"
            >
              {feed.mixes.slice(0, 5).map((m, i) => (
                <MixCard
                  key={m.id}
                  mix={m}
                  testid={`mix-${m.id}`}
                  className={i === 4 ? "hidden lg:block" : ""}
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
                  className={i === 4 ? "hidden lg:block" : ""}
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
                  className={i === 4 ? "hidden lg:block" : ""}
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
                  className={i === 4 ? "hidden lg:block" : ""}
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
