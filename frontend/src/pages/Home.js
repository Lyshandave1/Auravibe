import { useEffect, useState, useMemo } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { usePlayer } from "@/context/PlayerContext";
import { useLanguage } from "@/context/LanguageContext";
import { Rail } from "@/components/Rail";
import { AlbumCard } from "@/components/cards/AlbumCard";
import { MixCard } from "@/components/cards/MixCard";
import { greeting } from "@/lib/format";
import { Play, Loader2 } from "lucide-react";
import { resolveUrl } from "@/lib/api";

let memoryFeed = null;

export default function Home() {
  const { user } = useAuth();
  const { history } = useData();
  const { playCollection } = usePlayer();
  const { t } = useLanguage();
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

  // Calculate user's most played songs / heavy rotation from history
  const userHeavyRotation = useMemo(() => {
    if (!history || history.length === 0) return null;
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
      title: `${user?.name?.split(" ")[0] || "Your"} Heavy Rotation`,
      description: `Your most played favorite tracks • ${sorted.length} songs`,
      cover: sorted[0]?.coverUrl || "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=900&q=80",
      songs: sorted,
      isPersonal: true,
    };
  }, [history, user]);

  // Also rotate artwork across the top heavy rotation songs
  const [artIdx, setArtIdx] = useState(0);
  const rawMixes = feed?.mixes || [];
  const mixes = userHeavyRotation ? [userHeavyRotation, ...rawMixes] : rawMixes;
  const [featuredIdx, setFeaturedIdx] = useState(0);
  const [isHovered, setIsHovered] = useState(false);

  // Auto-rotate mixes and album covers every 4.5 seconds
  useEffect(() => {
    if (isHovered || mixes.length <= 1) return;
    const interval = setInterval(() => {
      setFeaturedIdx((prev) => (prev + 1) % Math.min(mixes.length, 6));
      setArtIdx((prev) => prev + 1);
    }, 4500);
    return () => clearInterval(interval);
  }, [mixes.length, isHovered]);

  const rawFeatured = mixes[featuredIdx] || mixes[0];
  const featured = useMemo(() => {
    if (!rawFeatured) return null;
    if (rawFeatured.isPersonal && rawFeatured.songs?.length > 1) {
      const currentSongArt = rawFeatured.songs[artIdx % rawFeatured.songs.length];
      return {
        ...rawFeatured,
        cover: currentSongArt?.coverUrl || rawFeatured.cover,
      };
    }
    return rawFeatured;
  }, [rawFeatured, artIdx]);

  if (loading) {
    return <div className="flex items-center justify-center py-40"><Loader2 className="animate-spin text-primary" size={32} /></div>;
  }

  return (
    <div data-testid="home-page">
      {/* Hero */}
      <div className="mb-10">
        <p className="text-sm font-mono uppercase tracking-widest text-muted-foreground">{greeting()}</p>
        <h1 className="font-display text-4xl md:text-5xl font-bold tracking-tight mt-2">
          {user?.name?.split(" ")[0] || t("welcome", "Welcome")}
        </h1>
        <p className="text-muted-foreground mt-2 text-base md:text-lg">Pick up where you left off, or discover something new.</p>
      </div>

      {featured && (
        <div 
          className="relative rounded-2xl overflow-hidden mb-12 h-56 md:h-72 group cursor-pointer" 
          data-testid="home-featured"
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          onClick={() => playCollection(featured.songs, 0, false)}
        >
          <img 
            key={featured.id + featured.cover}
            src={resolveUrl(featured.cover)} 
            alt="" 
            className="absolute inset-0 w-full h-full object-cover transition-all duration-1000 group-hover:scale-105 animate-fade-in" 
          />
          <div className="absolute inset-0 bg-gradient-to-r from-black via-black/60 to-transparent" />
          <div className="relative z-10 h-full flex flex-col justify-end p-8">
            <div className="flex items-center gap-2">
              <p className="text-xs font-mono uppercase tracking-widest text-primary font-semibold transition-colors">
                {featured.isPersonal ? "🔥 YOUR HEAVY ROTATION" : t("featured_mix", "Featured Mix")}
              </p>
              {mixes.length > 1 && (
                <div className="flex items-center gap-1.5 ml-2" onClick={(e) => e.stopPropagation()}>
                  {mixes.slice(0, 6).map((_, idx) => (
                    <button
                      key={idx}
                      onClick={() => setFeaturedIdx(idx)}
                      className={`h-1.5 rounded-full transition-all duration-300 ${idx === featuredIdx ? "w-6 bg-primary" : "w-1.5 bg-white/40 hover:bg-white/70"}`}
                      aria-label={`Slide ${idx + 1}`}
                    />
                  ))}
                </div>
              )}
            </div>
            <h2 className="font-display text-3xl md:text-4xl font-bold text-white mt-1 transition-all duration-500">{featured.title}</h2>
            <p className="text-white/70 mt-1 max-w-md">{featured.description}</p>
            <button className="mt-4 w-fit flex items-center gap-2 bg-primary text-white rounded-full px-6 py-2.5 font-medium hover:scale-105 transition-transform" data-testid="home-featured-play">
              <Play size={18} className="fill-current" /> Play
            </button>
          </div>
        </div>
      )}

      {recentSongs.length > 0 && (
        <Rail title="Recently Played" testid="rail-recent">
          {recentSongs.map((s, i) => <AlbumCard key={s.id} song={s} list={recentSongs} index={i} testid={`recent-card-${i}`} />)}
        </Rail>
      )}

      {feed?.mixes?.length > 0 && (
        <Rail title="Made For You" subtitle="Mixes tailored to your taste" testid="rail-mixes">
          {feed.mixes.map((m) => <MixCard key={m.id} mix={m} testid={`mix-${m.id}`} />)}
        </Rail>
      )}

      {feed?.popular?.length > 0 && (
        <Rail title="Popular Right Now" testid="rail-popular">
          {feed.popular.map((s, i) => <AlbumCard key={s.id} song={s} list={feed.popular} index={i} testid={`popular-card-${i}`} />)}
        </Rail>
      )}

      {feed?.recommended?.length > 0 && (
        <Rail title="Recommended" testid="rail-recommended">
          {feed.recommended.map((s, i) => <AlbumCard key={s.id} song={s} list={feed.recommended} index={i} testid={`recommended-card-${i}`} />)}
        </Rail>
      )}

      {feed?.new_releases?.length > 0 && (
        <Rail title="Fresh Finds" testid="rail-new">
          {feed.new_releases.map((s, i) => <AlbumCard key={s.id} song={s} list={feed.new_releases} index={i} testid={`new-card-${i}`} />)}
        </Rail>
      )}
    </div>
  );
}
