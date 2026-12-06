import React from "react";
import { Play, Pause, Star } from "lucide-react";
import { resolveUrl } from "@/lib/api";
import { usePlayer } from "@/context/PlayerContext";
import { useData } from "@/context/DataContext";
import { SongActions } from "@/components/SongActions";
import { Song } from "@/types/api";

const FALLBACK = "https://images.unsplash.com/photo-1614680376573-df3480f0c6ff?w=400&q=80";

export interface AlbumCardProps {
  song: Song;
  list?: Song[] | null;
  index?: number | null;
  testid?: string;
  className?: string;
}

export function AlbumCard({
  song,
  list = null,
  index = null,
  testid = "album-card",
  className = "",
}: AlbumCardProps) {
  const { playSong, currentSong, isPlaying, togglePlay } = usePlayer();
  const { isFavorite, toggleFavorite } = useData();
  const isCurrent = currentSong?.id === song.id;
  const liked = isFavorite(song.id);

  const handlePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isCurrent) togglePlay();
    else playSong(song, list, index);
  };

  return (
    <div className={`group w-full select-none ${className}`} data-testid={testid}>
      <div className="relative rounded-xl overflow-hidden shadow-lg shadow-black/20 aspect-square bg-elevated">
        <img
          src={resolveUrl(song.coverUrl) || FALLBACK}
          alt={song.title}
          loading="lazy"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).src = FALLBACK;
          }}
          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
        <button
          onClick={handlePlay}
          data-testid={`${testid}-play`}
          className="absolute bottom-3 right-3 w-11 h-11 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-md translate-y-2 opacity-0 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300 hover:scale-105 cursor-pointer"
          aria-label={isCurrent && isPlaying ? "Pause" : "Play"}
        >
          {isCurrent && isPlaying ? (
            <Pause size={20} className="fill-current" />
          ) : (
            <Play size={20} className="fill-current ml-0.5" />
          )}
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            toggleFavorite(song);
          }}
          data-testid={`${testid}-like`}
          className={`absolute top-3 left-3 w-9 h-9 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center transition-all duration-300 hover:scale-110 cursor-pointer ${
            liked ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          }`}
          aria-label="Favorite"
        >
          <Star size={19} className={liked ? "fill-primary text-primary" : "text-white"} />
        </button>
      </div>
      <div className="mt-3 flex items-start justify-between gap-1">
        <div className="min-w-0">
          <p
            className={`text-sm font-semibold truncate ${isCurrent ? "text-primary" : "text-foreground"}`}
          >
            {song.title}
          </p>
          <p className="text-xs text-muted-foreground truncate mt-0.5">{song.artist}</p>
        </div>
        <div className="opacity-0 group-hover:opacity-100 transition-opacity -mr-1">
          <SongActions
            song={song}
            contextList={list || undefined}
            contextIndex={index ?? undefined}
            testid={`${testid}-menu`}
          />
        </div>
      </div>
    </div>
  );
}

export default AlbumCard;
