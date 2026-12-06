import React from "react";
import { SongRow } from "@/components/SongRow";
import { Music2 } from "lucide-react";
import { Song } from "@/types/api";

export interface SongListProps {
  songs: Song[];
  onRemove?: ((song: Song, index: number) => void) | null;
  removeLabel?: string;
  numbered?: boolean;
  emptyText?: string;
  testid?: string;
  onSongClick?: ((song: Song) => void) | null;
}

export function SongList({
  songs,
  onRemove = null,
  removeLabel = "Remove",
  numbered = false,
  emptyText = "No songs here yet",
  testid = "song-list",
  onSongClick = null,
}: SongListProps) {
  if (!songs || songs.length === 0) {
    return (
      <div
        className="flex flex-col items-center justify-center py-16 text-center"
        data-testid={`${testid}-empty`}
      >
        <Music2 size={40} className="text-muted-foreground mb-3" />
        <p className="text-muted-foreground">{emptyText}</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col" data-testid={testid}>
      {songs.map((song, i) => (
        <SongRow
          key={`${song.id}-${i}`}
          song={song}
          list={songs}
          index={i}
          number={numbered ? i + 1 : null}
          onRemove={onRemove ? () => onRemove(song, i) : null}
          removeLabel={removeLabel}
          testid={`${testid}-row-${i}`}
          onSongClick={onSongClick}
        />
      ))}
    </div>
  );
}
