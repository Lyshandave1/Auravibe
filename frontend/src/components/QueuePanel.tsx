import { useState } from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { usePlayer } from "@/context/PlayerContext";
import { useUI } from "@/context/UIContext";
import { resolveUrl } from "@/lib/api";
import { Song } from "@/types/api";
import { Play, Pause, X, Trash2, GripVertical, ChevronUp, ChevronDown, Music2 } from "lucide-react";

export function QueuePanel() {
  const {
    queue,
    currentIndex,
    currentSong,
    isPlaying,
    playIndex,
    togglePlay,
    removeFromQueue,
    reorderQueue,
    clearQueue,
  } = usePlayer();
  const { queueOpen, setQueueOpen } = useUI();
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const upcoming = queue.map((s, i) => ({ s, i })).filter(({ i }) => i > currentIndex);

  return (
    <Sheet open={queueOpen} onOpenChange={setQueueOpen}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-md bg-card border-border p-0 flex flex-col"
        data-testid="queue-panel"
      >
        <SheetHeader className="px-6 pt-6 pb-3 border-b border-border">
          <SheetDescription className="sr-only">Playback queue list</SheetDescription>
          <div className="flex items-center justify-between pr-8">
            <SheetTitle className="font-display text-xl">Queue</SheetTitle>
            {queue.length > 0 && (
              <button
                onClick={clearQueue}
                data-testid="queue-clear"
                className="text-xs font-medium text-muted-foreground hover:text-destructive flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-accent/40 hover:bg-destructive/10 transition-colors cursor-pointer"
              >
                <Trash2 size={13} /> Clear
              </button>
            )}
          </div>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-4 py-4 pb-28">
          {queue.length === 0 && (
            <p className="text-center text-muted-foreground py-16">Your queue is empty</p>
          )}

          {currentSong && (
            <div className="mb-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-2 mb-2">
                Now Playing
              </p>
              <QueueItem
                song={currentSong}
                isCurrent
                onPlay={togglePlay}
                isPlaying={isPlaying}
                testid="queue-current"
              />
            </div>
          )}

          {upcoming.length > 0 && (
            <>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-2 mb-2">
                Next Up
              </p>
              {upcoming.map(({ s, i }) => (
                <div
                  key={`${s.id}-${i}`}
                  draggable
                  onDragStart={() => setDragIndex(i)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIndex != null && dragIndex !== i) {
                      reorderQueue(dragIndex, i);
                    }
                    setDragIndex(null);
                  }}
                  data-testid={`queue-item-${i}`}
                >
                  <QueueItem
                    song={s}
                    onPlay={() => playIndex(i)}
                    onRemove={() => removeFromQueue(i)}
                    onUp={i > currentIndex + 1 ? () => reorderQueue(i, i - 1) : null}
                    onDown={i < queue.length - 1 ? () => reorderQueue(i, i + 1) : null}
                    draggable
                    testid={`queue-item-inner-${i}`}
                  />
                </div>
              ))}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

interface QueueItemProps {
  song: Song;
  isCurrent?: boolean;
  isPlaying?: boolean;
  onPlay?: () => void;
  onRemove?: (() => void) | null;
  onUp?: (() => void) | null;
  onDown?: (() => void) | null;
  draggable?: boolean;
  testid?: string;
}

function QueueItem({
  song,
  isCurrent = false,
  isPlaying = false,
  onPlay,
  onRemove,
  onUp,
  onDown,
  draggable,
  testid,
}: QueueItemProps) {
  return (
    <div
      className={`group flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-accent transition-colors ${isCurrent ? "bg-accent" : ""}`}
      data-testid={testid}
    >
      {draggable && (
        <GripVertical
          size={16}
          className="text-muted-foreground cursor-grab shrink-0 hidden sm:block"
        />
      )}
      <button
        onClick={onPlay}
        className="relative w-11 h-11 rounded-md overflow-hidden bg-elevated flex items-center justify-center shrink-0 cursor-pointer"
        data-testid={`${testid}-play`}
      >
        {resolveUrl(song.coverUrl) ? (
          <img
            src={resolveUrl(song.coverUrl)}
            alt=""
            onError={(e) => {
              (e.currentTarget as HTMLElement).style.display = "none";
            }}
            className="w-full h-full object-cover"
          />
        ) : (
          <Music2 size={16} className="text-muted-foreground/60" />
        )}
        <span className="absolute inset-0 bg-black/40 rounded-md flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
          {isCurrent && isPlaying ? (
            <Pause size={16} className="text-white fill-white" />
          ) : (
            <Play size={16} className="text-white fill-white" />
          )}
        </span>
      </button>
      <div className="min-w-0 flex-1 cursor-pointer" onClick={onPlay} role="button">
        <p
          className={`text-sm font-medium truncate ${isCurrent ? "text-primary" : "text-foreground"}`}
        >
          {song.title}
        </p>
        <p className="text-xs text-muted-foreground truncate">{song.artist}</p>
      </div>
      <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
        {onUp && (
          <button
            onClick={onUp}
            className="p-1 text-muted-foreground hover:text-foreground cursor-pointer"
            aria-label="Move up"
          >
            <ChevronUp size={16} />
          </button>
        )}
        {onDown && (
          <button
            onClick={onDown}
            className="p-1 text-muted-foreground hover:text-foreground cursor-pointer"
            aria-label="Move down"
          >
            <ChevronDown size={16} />
          </button>
        )}
        {onRemove && (
          <button
            onClick={onRemove}
            className="p-1 text-muted-foreground hover:text-destructive cursor-pointer"
            aria-label="Remove"
            data-testid={`${testid}-remove`}
          >
            <X size={16} />
          </button>
        )}
      </div>
    </div>
  );
}
