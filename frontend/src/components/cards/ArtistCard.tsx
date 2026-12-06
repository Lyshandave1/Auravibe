import React from "react";
import { resolveUrl } from "@/lib/api";
import { getArtistAvatarFallback } from "@/lib/artists";

export interface ArtistCardProps {
  artist: {
    id?: string;
    name: string;
    coverUrl?: string;
    image?: string;
    picture?: string;
    avatar?: string;
    imageUrl?: string;
  };
  onClick?: () => void;
  testid?: string;
  className?: string;
}

export function ArtistCard({
  artist,
  onClick,
  testid = "artist-card",
  className = "",
}: ArtistCardProps) {
  const fallback = getArtistAvatarFallback(artist?.name || "Artist");
  const imgSrc =
    artist?.coverUrl || artist?.image || artist?.picture || artist?.avatar || artist?.imageUrl;

  return (
    <div
      className={`group w-[168px] shrink-0 select-none cursor-pointer text-center ${className}`}
      data-testid={testid}
      onClick={onClick}
    >
      <div className="relative rounded-full overflow-hidden shadow-lg shadow-black/20 aspect-square bg-elevated mx-auto select-none">
        <img
          src={resolveUrl(imgSrc) || fallback}
          alt={artist.name}
          loading="lazy"
          draggable={false}
          onError={(e) => {
            const target = e.currentTarget as HTMLImageElement;
            target.onerror = null;
            target.src = fallback;
          }}
          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105 pointer-events-none select-none"
        />
      </div>
      <p className="mt-3 text-sm font-semibold truncate text-foreground">{artist.name}</p>
      <p className="text-xs text-muted-foreground truncate mt-0.5">Artist</p>
    </div>
  );
}

export default ArtistCard;
