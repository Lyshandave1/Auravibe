import React from "react";
import { useNavigate } from "react-router-dom";
import { useData } from "@/context/DataContext";
import { usePlayer } from "@/context/PlayerContext";
import { resolveUrl } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Play, Pause, X, Clock, Trash2, ArrowLeft } from "lucide-react";
import { Song } from "@/types";

const FALLBACK = "https://images.unsplash.com/photo-1614680376573-df3480f0c6ff?w=200&q=80";

export default function History() {
  const navigate = useNavigate();
  const { history, clearHistory, removeHistoryEntry, dataLoading } = useData();
  const { playSong, currentSong, isPlaying, togglePlay } = usePlayer();
  const songs: Song[] = history.map((h) => h.song);

  return (
    <div data-testid="history-page" className="w-full">
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => navigate(-1)}
            data-testid="history-back"
            className="p-1.5 -ml-1 rounded-full hover:bg-accent text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            title="Go back"
            aria-label="Back"
          >
            <ArrowLeft size={20} />
          </button>
          <h1 className="font-display text-xl sm:text-2xl md:text-3xl font-bold tracking-tight">
            Listening History
          </h1>
        </div>
        {history.length > 0 && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="outline"
                className="rounded-full gap-1.5 border-border h-8 px-3 text-xs"
                data-testid="history-clear"
              >
                <Trash2 size={13} /> Clear History
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent className="bg-card border-border">
              <AlertDialogHeader>
                <AlertDialogTitle>Clear listening history?</AlertDialogTitle>
                <AlertDialogDescription>
                  This will permanently remove your entire listening history.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={clearHistory}
                  className="bg-destructive hover:bg-destructive/90"
                  data-testid="history-clear-confirm"
                >
                  Clear
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>

      {dataLoading && history.length === 0 ? (
        <div className="space-y-3 py-4 animate-pulse">
          {[1, 2, 3, 4, 5, 6].map((k) => (
            <div key={k} className="h-14 bg-card/60 rounded-xl border border-border/40" />
          ))}
        </div>
      ) : history.length === 0 ? (
        <div
          className="flex flex-col items-center justify-center py-24 text-center"
          data-testid="history-empty"
        >
          <Clock size={44} className="text-muted-foreground mb-3" />
          <p className="font-display text-lg font-semibold">No history yet</p>
          <p className="text-muted-foreground mt-1">Songs you play will show up here.</p>
        </div>
      ) : (
        <div className="flex flex-col" data-testid="history-list">
          {history.map((entry, i) => {
            const song = entry.song;
            const isCurrent = currentSong?.id === song.id;
            return (
              <div
                key={entry.id}
                className="group grid grid-cols-[auto_1fr_auto] items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-accent transition-colors"
                data-testid={`history-item-${i}`}
              >
                <button
                  onClick={() => (isCurrent ? togglePlay() : playSong(song, songs, i))}
                  className="relative shrink-0"
                  data-testid={`history-play-${i}`}
                >
                  <img
                    src={resolveUrl(song.coverUrl) || FALLBACK}
                    alt=""
                    onError={(e) => {
                      e.currentTarget.src = FALLBACK;
                    }}
                    className="w-12 h-12 rounded-md object-cover"
                  />
                  <span className="absolute inset-0 bg-black/40 rounded-md flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                    {isCurrent && isPlaying ? (
                      <Pause size={16} className="text-white fill-white" />
                    ) : (
                      <Play size={16} className="text-white fill-white" />
                    )}
                  </span>
                </button>
                <div className="min-w-0">
                  <p
                    className={`text-sm font-medium truncate ${
                      isCurrent ? "text-primary" : "text-foreground"
                    }`}
                  >
                    {song.title}
                  </p>
                  <p className="text-xs text-muted-foreground truncate">
                    {song.artist}
                    {song.album ? ` · ${song.album}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-muted-foreground hidden sm:block">
                    {formatDate(entry.played_at)}
                  </span>
                  <button
                    onClick={() => removeHistoryEntry(entry.id)}
                    data-testid={`history-remove-${i}`}
                    className="p-1.5 rounded-full text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100 transition-all"
                    aria-label="Remove"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
