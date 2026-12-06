import React, { useState } from "react";
import { Play, Pause, Star, Music2 } from "lucide-react";
import { resolveUrl } from "@/lib/api";
import { usePlayer } from "@/context/PlayerContext";
import { useData } from "@/context/DataContext";
import { SongActions } from "@/components/SongActions";
import { Song } from "@/types/api";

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
  const [imgError, setImgError] = useState(false);
  const isCurrent = currentSong?.id === song.id;
  const liked = isFavorite(song.id);

  const handlePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isCurrent) togglePlay();
    else playSong(song, list, index);
  };

  return (
    <div
      className={`group w-full select-none cursor-pointer touch-manipulation ${className}`}
      data-testid={testid}
      onClick={handlePlay}
    >
      <div className="relative rounded-xl overflow-hidden shadow-lg shadow-black/20 aspect-square w-full bg-elevated">
        {song.coverUrl && !imgError ? (
          <img
            src={resolveUrl(song.coverUrl)}
            alt={song.title}
            loading="lazy"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-primary/25 via-card to-muted flex items-center justify-center">
            <Music2 size={32} className="text-muted-foreground" />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-40 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity duration-300" />
        <button
          onClick={handlePlay}
          data-testid={`${testid}-play`}
          className="absolute bottom-2.5 right-2.5 sm:bottom-3 sm:right-3 w-9 h-9 sm:w-11 sm:h-11 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-md opacity-95 sm:opacity-0 sm:translate-y-2 sm:group-hover:opacity-100 sm:group-hover:translate-y-0 transition-all duration-300 hover:scale-105 active:scale-95 cursor-pointer"
          aria-label={isCurrent && isPlaying ? "Pause" : "Play"}
        >
          {isCurrent && isPlaying ? (
            <Pause size={18} className="fill-current" />
          ) : (
            <Play size={18} className="fill-current ml-0.5" />
          )}
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            toggleFavorite(song);
          }}
          data-testid={`${testid}-like`}
          className={`absolute top-2.5 left-2.5 sm:top-3 sm:left-3 w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-black/45 backdrop-blur-md flex items-center justify-center transition-all duration-300 hover:scale-110 cursor-pointer ${
            liked ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          }`}
          aria-label="Favorite"
        >
          <Star size={17} className={liked ? "fill-primary text-primary" : "text-white"} />
        </button>
      </div>
      <div
        className="mt-2 sm:mt-3 flex items-start justify-between gap-1"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0 cursor-pointer" onClick={handlePlay}>
          <p
            className={`text-sm font-semibold truncate ${isCurrent ? "text-primary" : "text-foreground"}`}
          >
            {song.title}
          </p>
          <p className="text-xs text-muted-foreground truncate mt-0.5">{song.artist}</p>
        </div>
        <div className="opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity -mr-1">
          <SongActions
            song={song}
            testid={`${testid}-menu`}
          />
        </div>
      </div>
    </div>
  );
}

export default AlbumCard;
