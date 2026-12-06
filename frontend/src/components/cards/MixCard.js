import { Play } from "lucide-react";
import { resolveUrl } from "@/lib/api";
import { usePlayer } from "@/context/PlayerContext";

const FALLBACK = "https://images.unsplash.com/photo-1614680376573-df3480f0c6ff?w=400&q=80";

export function MixCard({ mix, testid = "mix-card", className = "" }) {
  const { playCollection } = usePlayer();
  return (
    <div className={`group w-full select-none cursor-pointer ${className}`} data-testid={testid}
      onClick={() => playCollection(mix.songs, 0, false)}>
      <div className="relative rounded-xl overflow-hidden shadow-lg shadow-black/20 aspect-square bg-elevated">
        <img
          src={resolveUrl(mix.cover) || FALLBACK}
          alt={mix.title}
          loading="lazy"
          onError={(e) => { e.currentTarget.src = FALLBACK; }}
          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
        <div className="absolute bottom-0 left-0 p-4">
          <p className="font-display font-bold text-lg text-white leading-tight">{mix.title}</p>
        </div>
        <button
          data-testid={`${testid}-play`}
          onClick={(e) => { e.stopPropagation(); playCollection(mix.songs, 0, false); }}
          className="absolute bottom-4 right-4 w-11 h-11 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-[0_4px_20px_rgba(255,51,102,0.5)] translate-y-2 opacity-0 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300 hover:scale-110"
          aria-label="Play mix"
        >
          <Play size={20} className="fill-current ml-0.5" />
        </button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground truncate px-0.5">{mix.description}</p>
    </div>
  );
}
