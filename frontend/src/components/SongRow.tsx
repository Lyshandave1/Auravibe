import { useState } from "react";
import { Play, Pause, Star, Music2 } from "lucide-react";
import { resolveUrl } from "@/lib/api";
import { usePlayer } from "@/context/PlayerContext";
import { useData } from "@/context/DataContext";
import { formatTime } from "@/lib/format";
import { SongActions } from "@/components/SongActions";
import { Song } from "@/types/api";

export interface SongRowProps {
  song: Song;
  list?: Song[];
  index?: number;
  number?: number | string | null;
  onRemove?: ((song: Song) => void) | null;
  removeLabel?: string;
  showAlbum?: boolean;
  testid?: string;
  onSongClick?: ((song: Song) => void) | null;
}

export function SongRow({
  song,
  list,
  index,
  number = null,
  onRemove = null,
  removeLabel = "Remove",
  showAlbum = true,
  testid = "song-row",
  onSongClick = null,
}: SongRowProps) {
  const { playSong, currentSong, isPlaying, togglePlay } = usePlayer();
  const { isFavorite, toggleFavorite } = useData();
  const [imgError, setImgError] = useState(false);
  const isCurrent = currentSong?.id === song.id;
  const liked = isFavorite(song.id);
  const isFullTrack =
    song.availability === "full" ||
    song.playbackMode === "resolver" ||
    song.playbackMode === "direct";

  const sourceLabel = {
    audius: "Audius",
    jamendo: "Jamendo",
    navidrome: "Library",
    upload: "Upload",
  }[song.source];

  const handlePlay = () => {
    if (onSongClick) onSongClick(song);
    if (isCurrent) togglePlay();
    else playSong(song, list, index);
  };

  return (
    <div
      className="group grid grid-cols-[auto_1fr_auto] md:grid-cols-[32px_1fr_1fr_auto_auto] items-center gap-3 md:gap-4 px-3 py-2 rounded-lg hover:bg-accent active:bg-accent/80 transition-colors cursor-pointer touch-manipulation"
      onClick={handlePlay}
      data-testid={testid}
    >
      <div className="w-8 flex items-center justify-center shrink-0">
        {isCurrent && isPlaying ? (
          <div className="flex items-end gap-0.5 h-4" data-testid={`${testid}-eq`}>
            <span className="eq-bar h-3" style={{ animationDelay: "0s" }} />
            <span className="eq-bar h-4" style={{ animationDelay: "0.3s" }} />
            <span className="eq-bar h-2" style={{ animationDelay: "0.15s" }} />
          </div>
        ) : (
          <>
            <span
              className={`text-sm font-semibold tabular-nums text-foreground/75 group-hover:hidden ${number == null ? "hidden" : ""}`}
            >
              {number}
            </span>
            <button
              className={`text-foreground ${number == null ? "flex" : "hidden group-hover:flex"} items-center justify-center`}
              aria-label="Play"
              data-testid={`${testid}-play`}
            >
              {isCurrent && isPlaying ? (
                <Pause size={16} className="fill-current" />
              ) : (
                <Play size={16} className="fill-current" />
              )}
            </button>
          </>
        )}
      </div>

      <div className="flex items-center gap-3 min-w-0">
        {song.coverUrl && !imgError ? (
          <img
            src={resolveUrl(song.coverUrl)}
            alt=""
            loading="lazy"
            onError={() => setImgError(true)}
            className="w-10 h-10 rounded-md object-cover shrink-0 bg-elevated"
          />
        ) : (
          <div className="w-10 h-10 rounded-md bg-gradient-to-br from-primary/25 to-muted flex items-center justify-center shrink-0">
            <Music2 size={16} className="text-muted-foreground" />
          </div>
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <p
              className={`text-sm font-semibold truncate ${isCurrent ? "text-primary" : "text-foreground"}`}
            >
              {song.title}
            </p>
            {isFullTrack && sourceLabel && (
              <span
                className="shrink-0 rounded-full bg-primary/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-primary"
                title="Direct full-length track"
              >
                {sourceLabel}
              </span>
            )}
          </div>
          <p className="text-xs font-medium text-muted-foreground truncate">{song.artist}</p>
        </div>
      </div>

      {showAlbum && (
        <p className="hidden md:block text-sm font-medium text-muted-foreground truncate">
          {song.album || "Single"}
        </p>
      )}

      <button
        onClick={(e) => {
          e.stopPropagation();
          toggleFavorite(song);
        }}
        data-testid={`${testid}-like`}
        className={`hidden md:flex p-1.5 rounded-full transition-all ${
          liked
            ? "text-primary opacity-100"
            : "text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-foreground"
        }`}
        aria-label="Favorite"
      >
        <Star size={19} className={liked ? "fill-primary text-primary" : ""} />
      </button>

      <div className="flex items-center gap-1.5 justify-end shrink-0" onClick={(e) => e.stopPropagation()}>
        <span className="text-xs font-semibold text-foreground/80 tabular-nums w-11 text-right">
          {song.duration ? formatTime(song.duration) : isFullTrack ? "--:--" : "0:30"}
        </span>
        <SongActions
          song={song}
          onRemove={onRemove ? () => onRemove(song) : null}
          removeLabel={removeLabel}
          testid={`${testid}-menu`}
        />
      </div>
    </div>
  );
}
