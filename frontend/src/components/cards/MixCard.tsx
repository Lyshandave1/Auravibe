import { Play } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { resolveUrl } from "@/lib/api";
import { usePlayer } from "@/context/PlayerContext";
import { Song } from "@/types/api";

export interface MixCardProps {
  mix: {
    id?: string;
    title: string;
    description?: string;
    cover?: string;
    songs: Song[];
  };
  testid?: string;
  className?: string;
}

export function MixCard({ mix, testid = "mix-card", className = "" }: MixCardProps) {
  const { playCollection } = usePlayer();
  const navigate = useNavigate();
  const songCover = mix.songs?.[0]?.coverUrl || "";
  const coverUrl = mix.cover || songCover;
  const mixRouteId = (mix.id || mix.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")).replace(
    /_/g,
    "-"
  );

  return (
    <div
      className={`group w-full select-none cursor-pointer touch-manipulation ${className}`}
      data-testid={testid}
      onClick={() => navigate(`/section/${encodeURIComponent(mixRouteId)}`)}
    >
      <div className="relative rounded-xl overflow-hidden shadow-md shadow-black/20 aspect-square w-full bg-elevated">
        <img
          src={resolveUrl(coverUrl)}
          alt={mix.title}
          loading="lazy"
          onError={(e) => {
            const target = e.currentTarget as HTMLImageElement;
            if (songCover && target.src !== songCover) {
              target.src = songCover;
            }
          }}
          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
        {mix.songs?.length > 0 && (
          <span className="absolute top-2 left-2 rounded-full bg-black/60 backdrop-blur-md px-2 py-0.5 text-[10px] font-mono font-semibold text-white/95 border border-white/10">
            {mix.songs.length} songs
          </span>
        )}
        <div className="absolute bottom-0 left-0 right-12 p-2.5 sm:p-3">
          <p className="font-display font-bold text-xs sm:text-sm lg:text-[15px] text-white leading-snug line-clamp-2">
            {mix.title}
          </p>
        </div>
        <button
          data-testid={`${testid}-play`}
          onClick={(e) => {
            e.stopPropagation();
            playCollection(mix.songs, 0, false);
          }}
          className="absolute bottom-2.5 right-2.5 sm:bottom-3 sm:right-3 w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-md opacity-95 sm:opacity-0 sm:translate-y-2 sm:group-hover:opacity-100 sm:group-hover:translate-y-0 transition-all duration-300 hover:scale-105 active:scale-95 cursor-pointer"
          aria-label={`Play ${mix.title}`}
        >
          <Play size={15} className="fill-current ml-0.5" />
        </button>
      </div>
      <p className="mt-1.5 text-[11px] sm:text-xs text-muted-foreground truncate px-0.5">
        {mix.description}
      </p>
    </div>
  );
}

export default MixCard;
