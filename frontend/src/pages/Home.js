import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { usePlayer } from "@/context/PlayerContext";
import { Rail } from "@/components/Rail";
import { AlbumCard } from "@/components/cards/AlbumCard";
import { MixCard } from "@/components/cards/MixCard";
import { greeting } from "@/lib/format";
import { Play, Loader2 } from "lucide-react";
import { resolveUrl } from "@/lib/api";

export default function Home() {
  const { user } = useAuth();
  const { history } = useData();
  const { playCollection } = usePlayer();
  const [feed, setFeed] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get("/music/feed").then((r) => setFeed(r.data)).catch(() => {}).finally(() => setLoading(false));
  }, []);

  const recentSongs = [];
  const seen = new Set();
  for (const h of history) {
    if (!seen.has(h.song.id)) { seen.add(h.song.id); recentSongs.push(h.song); }
    if (recentSongs.length >= 12) break;
  }

  const featured = feed?.mixes?.[0];

  if (loading) {
    return <div className="flex items-center justify-center py-40"><Loader2 className="animate-spin text-primary" size={32} /></div>;
  }

  return (
    <div data-testid="home-page">
      {/* Hero */}
      <div className="mb-10">
        <p className="text-sm font-mono uppercase tracking-widest text-muted-foreground">{greeting()}</p>
        <h1 className="font-display text-4xl md:text-5xl font-bold tracking-tight mt-2">
          {user?.name?.split(" ")[0] || "Welcome"}
        </h1>
        <p className="text-muted-foreground mt-2 text-base md:text-lg">Pick up where you left off, or discover something new.</p>
      </div>

      {featured && (
        <div className="relative rounded-2xl overflow-hidden mb-12 h-56 md:h-72 group cursor-pointer" data-testid="home-featured"
          onClick={() => playCollection(featured.songs, 0, false)}>
          <img src={resolveUrl(featured.cover)} alt="" className="absolute inset-0 w-full h-full object-cover transition-transform duration-700 group-hover:scale-105" />
          <div className="absolute inset-0 bg-gradient-to-r from-black via-black/60 to-transparent" />
          <div className="relative z-10 h-full flex flex-col justify-end p-8">
            <p className="text-xs font-mono uppercase tracking-widest text-white/70">Featured Mix</p>
            <h2 className="font-display text-3xl md:text-4xl font-bold text-white mt-1">{featured.title}</h2>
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
