import { resolveUrl } from "@/lib/api";

const FALLBACK = "https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?w=400&q=80";

export function ArtistCard({ artist, onClick, testid = "artist-card" }) {
  const imgSrc = artist?.coverUrl || artist?.image || artist?.picture || artist?.avatar;

  return (
    <div className="group w-[168px] shrink-0 select-none cursor-pointer text-center" data-testid={testid} onClick={onClick}>
      <div className="relative rounded-full overflow-hidden shadow-lg shadow-black/20 aspect-square bg-elevated mx-auto select-none">
        <img
          src={resolveUrl(imgSrc) || FALLBACK}
          alt={artist.name}
          loading="lazy"
          draggable={false}
          onError={(e) => { e.currentTarget.src = FALLBACK; }}
          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105 pointer-events-none select-none"
        />
      </div>
      <p className="mt-3 text-sm font-semibold truncate text-foreground">{artist.name}</p>
      <p className="text-xs text-muted-foreground truncate mt-0.5">Artist</p>
    </div>
  );
}
