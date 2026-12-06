import React from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useUI } from "@/context/UIContext";
import { useData } from "@/context/DataContext";
import { resolveUrl } from "@/lib/api";
import { Plus, Music2, Check } from "lucide-react";
import { Playlist } from "@/types/api";
import { toast } from "sonner";

export function AddToPlaylistModal() {
  const { addToPlaylistSong, setAddToPlaylistSong, openCreatePlaylist } = useUI();
  const { playlists, addToPlaylist } = useData();
  const open = !!addToPlaylistSong;
  const close = () => setAddToPlaylistSong(null);

  const handleAdd = async (pl: Playlist) => {
    if (!addToPlaylistSong) return;
    try {
      await addToPlaylist(pl.id, addToPlaylistSong);
      toast.success(`Added to ${pl.name || "playlist"}`);
    } catch {
      toast.error("Failed to add song to playlist");
    } finally {
      close();
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent
        className="bg-card border-border sm:max-w-md"
        data-testid="add-to-playlist-modal"
      >
        <DialogHeader>
          <DialogTitle className="font-display text-xl">Add to Playlist</DialogTitle>
        </DialogHeader>
        {addToPlaylistSong && (
          <p className="text-sm text-muted-foreground truncate -mt-2">
            {addToPlaylistSong.title} — {addToPlaylistSong.artist}
          </p>
        )}
        <button
          onClick={() => {
            close();
            openCreatePlaylist();
          }}
          data-testid="add-to-playlist-new"
          className="flex items-center gap-3 w-full px-3 py-3 rounded-lg hover:bg-accent transition-colors text-left cursor-pointer"
        >
          <span className="w-11 h-11 rounded-md bg-primary/15 flex items-center justify-center">
            <Plus size={20} className="text-primary" />
          </span>
          <span className="font-medium">New Playlist</span>
        </button>
        <div className="max-h-72 overflow-y-auto space-y-0.5">
          {playlists.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-6">No playlists yet</p>
          )}
          {playlists
            .filter((pl) => pl && pl.id)
            .map((pl) => {
              const exists = pl.songs?.some((s) => s.id === addToPlaylistSong?.id);
              const cover = pl.cover_url || pl.coverUrl || pl.songs?.[0]?.coverUrl;
              const count = pl.songs?.length ?? pl.song_count ?? 0;
              return (
                <button
                  key={pl.id}
                  onClick={() => !exists && handleAdd(pl)}
                  disabled={exists}
                  data-testid={`add-to-playlist-${pl.id}`}
                  className="flex items-center gap-3 w-full px-3 py-2.5 rounded-lg hover:bg-accent transition-colors text-left disabled:opacity-60 cursor-pointer"
                >
                  <span className="w-11 h-11 rounded-md bg-elevated flex items-center justify-center overflow-hidden shrink-0">
                    {cover ? (
                      <img src={resolveUrl(cover)} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <Music2 size={18} className="text-muted-foreground" />
                    )}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-medium truncate">{pl.name || "Untitled Playlist"}</span>
                    <span className="block text-xs text-muted-foreground">
                      {count} {count === 1 ? "song" : "songs"}
                    </span>
                  </span>
                  {exists && <Check size={18} className="text-primary shrink-0" />}
                </button>
              );
            })}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default AddToPlaylistModal;
