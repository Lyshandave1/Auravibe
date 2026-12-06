import { useState } from "react";
import { User } from "lucide-react";
import { resolveUrl } from "@/lib/api";
import { getOfficialArtistPortrait, prefetchArtistProfile } from "@/lib/artists";

export interface ArtistCardProps {
  artist: {
    id?: string;
    name: string;
    coverUrl?: string;
    image?: string;
    picture?: string;
    avatar?: string;
    imageUrl?: string;
    genre?: string;
    listeners?: string;
    nb_fan?: number;
    monthlyListeners?: number;
  };
  onClick?: () => void;
  testid?: string;
  className?: string;
  compactCarousel?: boolean;
}

export function ArtistCard({
  artist,
  onClick,
  testid = "artist-card",
  className = "",
  compactCarousel = false,
}: ArtistCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const officialSrc = getOfficialArtistPortrait(artist?.name);
  const rawSrc =
    officialSrc ||
    artist?.coverUrl ||
    artist?.image ||
    artist?.picture ||
    artist?.avatar ||
    artist?.imageUrl ||
    "";
  const resolvedSrc = !imgFailed && rawSrc ? resolveUrl(rawSrc) : "";

  const sizeClass = compactCarousel
    ? "w-[124px] sm:w-[144px] shrink-0"
    : "w-full max-w-[172px] mx-auto";

  return (
    <div
      className={`group ${sizeClass} select-none cursor-pointer text-center touch-manipulation ${className}`}
      data-testid={testid}
      onMouseEnter={() => prefetchArtistProfile(artist.name, artist)}
      onTouchStart={() => prefetchArtistProfile(artist.name, artist)}
      onClick={onClick}
    >
      <div className="relative rounded-full overflow-hidden shadow-lg shadow-black/20 aspect-square bg-elevated mx-auto select-none flex items-center justify-center border border-border/30">
        {resolvedSrc ? (
          <img
            src={resolvedSrc}
            alt={artist.name}
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105 pointer-events-none select-none"
          />
        ) : (
          <User size={36} className="text-muted-foreground/45" />
        )}
      </div>
      <p className="mt-3 text-sm font-semibold truncate text-foreground group-hover:text-primary transition-colors">
        {artist.name}
      </p>
      <p className="text-xs text-muted-foreground truncate mt-0.5">
        {artist.listeners || artist.genre || "Artist"}
      </p>
    </div>
  );
}

export default ArtistCard;
