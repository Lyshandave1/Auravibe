import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Play, Music2 } from "lucide-react";
import { resolveUrl } from "@/lib/api";
import { usePlayer } from "@/context/PlayerContext";
import { Playlist } from "@/types/api";

export interface PlaylistCardProps {
  playlist: Playlist;
  testid?: string;
}

export function PlaylistCard({ playlist, testid = "playlist-card" }: PlaylistCardProps) {
  const navigate = useNavigate();
  const { playCollection } = usePlayer();
  const [imgFailed, setImgFailed] = useState(false);
  const cover = playlist.cover_url || playlist.coverUrl || playlist.songs?.[0]?.coverUrl;
  const resolvedCover = !imgFailed && cover ? resolveUrl(cover) : "";
  const count = playlist.songs?.length ?? playlist.song_count ?? 0;

  return (
    <div
      className="group w-full select-none cursor-pointer touch-manipulation"
      data-testid={testid}
      onClick={() => navigate(`/playlist/${playlist.id}`)}
    >
      <div className="relative rounded-xl overflow-hidden shadow-lg shadow-black/20 aspect-square bg-elevated flex items-center justify-center">
        {resolvedCover ? (
          <img
            src={resolvedCover}
            alt={playlist.name || "Playlist"}
            loading="lazy"
            decoding="async"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        ) : (
          <Music2 size={44} className="text-muted-foreground" />
        )}
        {playlist.songs && playlist.songs.length > 0 && (
          <button
            data-testid={`${testid}-play`}
            onClick={(e) => {
              e.stopPropagation();
              playCollection(playlist.songs, 0, false);
            }}
            className="absolute bottom-3 right-3 w-11 h-11 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-md translate-y-2 opacity-0 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300 hover:scale-105 cursor-pointer"
            aria-label="Play playlist"
          >
            <Play size={20} className="fill-current ml-0.5" />
          </button>
        )}
      </div>
      <p className="mt-3 text-sm font-semibold truncate text-foreground">{playlist.name || "Untitled Playlist"}</p>
      <p className="text-xs text-muted-foreground truncate mt-0.5">
        {count} {count === 1 ? "song" : "songs"}
      </p>
    </div>
  );
}

export default PlaylistCard;
