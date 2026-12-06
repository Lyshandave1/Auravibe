import { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { api, resolveUrl } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { usePlayer } from "@/context/PlayerContext";
import { useLanguage } from "@/context/LanguageContext";
import { Rail } from "@/components/Rail";
import { AlbumCard } from "@/components/cards/AlbumCard";
import { MixCard } from "@/components/cards/MixCard";
import { Play, Loader2, ArrowRight } from "lucide-react";
import { TopArtistsWidget } from "@/components/widgets/TopArtistsWidget";
import { GenresWidget } from "@/components/widgets/GenresWidget";

let memoryFeed = null;

// Curated high-resolution featured artist slides matching top music trends
const FEATURED_HERO_SLIDES = [
  {
    id: "hero_juan_karlos",
    tag: "FEATURED ARTIST",
    title: "New Music Lives Here",
    artistCallout: "Still Here — juan karlos",
    description: "Pick up where you left off, or discover something new on Music.",
    searchTerm: "juan karlos",
    cover: "https://images.unsplash.com/photo-1516450360452-9312f5e86fc7?auto=format&fit=crop&w=1200&q=85",
  },
  {
    id: "hero_bruno_mars",
    tag: "GLOBAL SPOTLIGHT",
    title: "Feel-Good Rhythms",
    artistCallout: "24K Magic — Bruno Mars",
    description: "Experience the chart-topping funk, pop and soul hits from Bruno Mars.",
    searchTerm: "Bruno Mars",
    cover: "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=1200&q=85",
  },
  {
    id: "hero_the_weeknd",
    tag: "LATE NIGHT VIBES",
    title: "After Hours & Beyond",
    artistCallout: "Blinding Lights — The Weeknd",
    description: "Immerse yourself in cinematic synthwave, moody pop, and dark R&B.",
    searchTerm: "The Weeknd",
    cover: "https://images.unsplash.com/photo-1508700115892-45ecd05ae2ad?auto=format&fit=crop&w=1200&q=85",
  },
  {
    id: "hero_billie_eilish",
    tag: "TRENDING NOW",
    title: "Hit Me Hard and Soft",
    artistCallout: "Birds of a Feather — Billie Eilish",
    description: "Dive into ethereal vocals, deep basslines, and intimate storytelling.",
    searchTerm: "Billie Eilish",
    cover: "https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&w=1200&q=85",
  },
];

export default function Home() {
  const { user } = useAuth();
  const { history, settings } = useData();
  const { playCollection } = usePlayer();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [feed, setFeed] = useState(() => {
    if (memoryFeed) return memoryFeed;
    try {
      const stored = localStorage.getItem("av_home_feed");
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(!feed && !memoryFeed);

  const isPersonalizedEnabled = settings?.personalized !== false;

  useEffect(() => {
    api.get("/music/feed")
      .then((r) => {
        setFeed(r.data);
        memoryFeed = r.data;
        try { localStorage.setItem("av_home_feed", JSON.stringify(r.data)); } catch {}
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const recentSongs = [];
  const seen = new Set();
  for (const h of history) {
    if (!seen.has(h.song.id)) { seen.add(h.song.id); recentSongs.push(h.song); }
    if (recentSongs.length >= 12) break;
  }

  // Calculate user's most played songs / heavy rotation from history if personalized recommendations is enabled
  const userHeavyRotation = useMemo(() => {
    if (!isPersonalizedEnabled || !history || history.length === 0) return null;
    const countMap = new Map();
    const songMap = new Map();
    for (const h of history) {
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
      cover: sorted[0]?.coverUrl || "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=1200&q=85",
      songs: sorted,
      isPersonal: true,
    };
  }, [history, user, isPersonalizedEnabled]);

  const [featuredIdx, setFeaturedIdx] = useState(0);
  const [isHovered, setIsHovered] = useState(false);

  // Combine hero slides with personal heavy rotation if available
  const heroSlides = useMemo(() => {
    if (userHeavyRotation) {
      return [userHeavyRotation, ...FEATURED_HERO_SLIDES.slice(0, 3)];
    }
    return FEATURED_HERO_SLIDES;
  }, [userHeavyRotation]);

  // Auto-rotate hero slides every 5.5 seconds
  useEffect(() => {
    if (isHovered || heroSlides.length <= 1) return;
    const interval = setInterval(() => {
      setFeaturedIdx((prev) => (prev + 1) % heroSlides.length);
    }, 5500);
    return () => clearInterval(interval);
  }, [heroSlides.length, isHovered]);

  const currentHero = heroSlides[featuredIdx] || heroSlides[0];

  const handleHeroPlay = async (slide) => {
    if (slide.songs && slide.songs.length > 0) {
      playCollection(slide.songs, 0, false);
      return;
    }
    // If slide has search term (e.g. Bruno Mars), fetch and play their songs
    try {
      const res = await api.get("/music/search", { params: { q: slide.searchTerm || slide.title } });
      if (res.data?.songs?.length > 0) {
        playCollection(res.data.songs, 0, false);
      } else if (feed?.popular?.length > 0) {
        playCollection(feed.popular, 0, false);
      }
    } catch {
      if (feed?.popular?.length > 0) playCollection(feed.popular, 0, false);
    }
  };

  if (loading) {
    return <div className="flex items-center justify-center py-40"><Loader2 className="animate-spin text-primary" size={32} /></div>;
  }

  return (
    <div data-testid="home-page" className="w-full">
      {/* 2-Column Grid for Home View: Main content on left, Widgets on right */}
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_310px] 2xl:grid-cols-[1fr_340px] gap-8 items-start">
        
        {/* Left / Center Main Column */}
        <div className="min-w-0 space-y-10">
          {/* Featured Hero Banner */}
          {currentHero && (
            <div 
              className="relative rounded-3xl overflow-hidden min-h-[300px] md:h-[340px] bg-gradient-to-r from-[#1c1218] via-[#121217] to-[#0c0c10] border border-border/60 shadow-lg group" 
              data-testid="home-featured"
              onMouseEnter={() => setIsHovered(true)}
              onMouseLeave={() => setIsHovered(false)}
            >
              {/* Background Art with gradient blend */}
              <img 
                key={currentHero.id + currentHero.cover}
                src={resolveUrl(currentHero.cover)} 
                alt="" 
                className="absolute right-0 top-0 bottom-0 w-full md:w-3/5 h-full object-cover object-center opacity-65 md:opacity-80 transition-all duration-1000 group-hover:scale-105 animate-fade-in" 
              />
              <div className="absolute inset-0 bg-gradient-to-t md:bg-gradient-to-r from-background via-background/95 md:via-background/85 to-transparent z-1" />
              
              {/* Hero Content */}
              <div className="relative z-10 h-full flex flex-col justify-between p-6 md:p-10">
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
                      className="flex items-center gap-2.5 bg-primary text-primary-foreground font-semibold text-sm px-6 py-3 rounded-full shadow-[0_4px_16px_rgba(255,51,102,0.4)] hover:scale-105 active:scale-95 transition-all cursor-pointer"
                      data-testid="home-featured-play"
                    >
                      <Play size={16} className="fill-current" /> {t("play_now", "Play Now")}
                    </button>

                    <button
                      onClick={() => navigate(currentHero.searchTerm ? `/search?q=${encodeURIComponent(currentHero.searchTerm)}` : "/search")}
                      className="flex items-center gap-2 text-foreground font-medium text-sm px-5 py-3 rounded-full border border-border/80 bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10 hover:border-border transition-all cursor-pointer"
                    >
                      {t("browse_all", "Browse All")} <ArrowRight size={14} />
                    </button>
                  </div>

                  {/* Dot Indicators at the bottom */}
                  {heroSlides.length > 1 && (
                    <div className="flex items-center gap-1.5 pt-1" onClick={(e) => e.stopPropagation()}>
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

          {/* Recently Played */}
          {recentSongs.length > 0 && (
            <Rail title={t("recently_played", "Recently Played")} seeAllHref="/library?tab=recent" testid="rail-recent">
              {recentSongs.slice(0, 5).map((s, i) => <AlbumCard key={s.id} song={s} list={recentSongs} index={i} testid={`recent-card-${i}`} />)}
            </Rail>
          )}

          {/* Made For You */}
          {feed?.mixes?.length > 0 && (
            <Rail title={t("made_for_you", "Made For You")} subtitle={t("mixes_subtitle", "Mixes tailored to your taste")} seeAllHref="/search" testid="rail-mixes">
              {feed.mixes.slice(0, 5).map((m) => <MixCard key={m.id} mix={m} testid={`mix-${m.id}`} />)}
            </Rail>
          )}

          {/* Popular Right Now */}
          {feed?.popular?.length > 0 && (
            <Rail title={t("popular_right_now", "Popular Right Now")} seeAllHref="/section/popular" testid="rail-popular">
              {feed.popular.slice(0, 5).map((s, i) => <AlbumCard key={s.id} song={s} list={feed.popular} index={i} testid={`popular-card-${i}`} />)}
            </Rail>
          )}

          {/* Recommended */}
          {feed?.recommended?.length > 0 && (
            <Rail title={t("recommended", "Recommended")} seeAllHref="/section/recommended" testid="rail-recommended">
              {feed.recommended.slice(0, 5).map((s, i) => <AlbumCard key={s.id} song={s} list={feed.recommended} index={i} testid={`recommended-card-${i}`} />)}
            </Rail>
          )}

          {/* Fresh Finds */}
          {feed?.new_releases?.length > 0 && (
            <Rail title={t("fresh_finds", "Fresh Finds")} seeAllHref="/section/new" testid="rail-new">
              {feed.new_releases.slice(0, 5).map((s, i) => <AlbumCard key={s.id} song={s} list={feed.new_releases} index={i} testid={`new-card-${i}`} />)}
            </Rail>
          )}
        </div>

        {/* Right Sidebar Widgets (Top Artists & Genres) */}
        <div className="space-y-6 hidden xl:block sticky top-6">
          <TopArtistsWidget feed={feed} />
          <GenresWidget feed={feed} />
        </div>

      </div>

      {/* Mobile/Tablet Fallback for Widgets when screen < xl */}
      <div className="mt-12 space-y-8 block xl:hidden">
        <TopArtistsWidget feed={feed} />
        <GenresWidget feed={feed} />
      </div>
    </div>
  );
}

