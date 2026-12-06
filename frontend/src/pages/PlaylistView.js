import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { api, resolveUrl } from "@/lib/api";
import { useData } from "@/context/DataContext";
import { usePlayer } from "@/context/PlayerContext";
import { useUI } from "@/context/UIContext";
import { SongRow } from "@/components/SongRow";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Play, Shuffle, Pencil, Trash2, Music2, Loader2, GripVertical } from "lucide-react";
import { formatTotalDuration } from "@/lib/format";

export default function PlaylistView() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { playlists, removeFromPlaylist, deletePlaylist, reorderPlaylist } = useData();
  const { playCollection } = usePlayer();
  const { openRename } = useUI();
  const [playlist, setPlaylist] = useState(null);
  const [loading, setLoading] = useState(true);
  const [dragIndex, setDragIndex] = useState(null);
  const [localSongs, setLocalSongs] = useState([]);

  const cached = playlists.find((p) => p.id === id);

  useEffect(() => {
    let alive = true;
    api.get(`/playlists/${id}`).then((r) => { if (alive) { setPlaylist(r.data); setLocalSongs(r.data.songs); } })
      .catch(() => { if (alive) setPlaylist(null); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [id]);

  // keep in sync with context updates
  useEffect(() => { if (cached) { setPlaylist(cached); setLocalSongs(cached.songs); } }, [cached]);

  if (loading) return <div className="flex justify-center py-40"><Loader2 className="animate-spin text-primary" size={30} /></div>;
  if (!playlist) return <div className="py-40 text-center text-muted-foreground">Playlist not found</div>;

  const cover = localSongs[0]?.coverUrl;

  const handleRemove = (song) => removeFromPlaylist(id, song.id);
  const handleDelete = async () => { await deletePlaylist(id); navigate("/library?tab=playlists"); };

  const onDrop = (dropIndex) => {
    if (dragIndex == null || dragIndex === dropIndex) { setDragIndex(null); return; }
    const arr = [...localSongs];
    const [moved] = arr.splice(dragIndex, 1);
    arr.splice(dropIndex, 0, moved);
    setLocalSongs(arr);
    setDragIndex(null);
    reorderPlaylist(id, arr.map((s) => s.id));
  };

  return (
    <div data-testid="playlist-view" className="w-full">
      {/* Header */}
      <div className="flex flex-col md:flex-row gap-6 md:items-end mb-8">
        <div className="w-44 h-44 md:w-52 md:h-52 rounded-2xl overflow-hidden shrink-0 shadow-2xl bg-elevated flex items-center justify-center">
          {cover ? <img src={resolveUrl(cover)} alt={playlist.name} className="w-full h-full object-cover" /> : <Music2 size={56} className="text-muted-foreground" />}
        </div>
        <div className="min-w-0">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Playlist</p>
          <h1 className="font-display text-4xl md:text-5xl font-bold tracking-tight mt-2 break-words">{playlist.name}</h1>
          {playlist.description && <p className="text-muted-foreground mt-3 max-w-xl">{playlist.description}</p>}
          <p className="text-sm text-muted-foreground mt-3">{localSongs.length} songs · {formatTotalDuration(localSongs)}</p>
        </div>
      </div>

      {/* Controls */}
      <div className="flex items-center gap-3 mb-6">
        <Button onClick={() => playCollection(localSongs, 0, false)} disabled={!localSongs.length} className="rounded-full gap-2 bg-primary hover:bg-primary/90 h-12 px-7" data-testid="playlist-play"><Play size={18} className="fill-current" /> Play</Button>
        <Button onClick={() => playCollection(localSongs, 0, true)} disabled={!localSongs.length} variant="outline" className="rounded-full gap-2 border-border h-12 px-6" data-testid="playlist-shuffle"><Shuffle size={18} /> Shuffle</Button>
        <button onClick={() => openRename(playlist)} data-testid="playlist-edit" className="p-3 rounded-full text-muted-foreground hover:text-foreground hover:bg-accent transition-colors" aria-label="Edit"><Pencil size={18} /></button>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <button data-testid="playlist-delete" className="p-3 rounded-full text-muted-foreground hover:text-destructive hover:bg-accent transition-colors" aria-label="Delete"><Trash2 size={18} /></button>
          </AlertDialogTrigger>
          <AlertDialogContent className="bg-card border-border">
            <AlertDialogHeader>
              <AlertDialogTitle>Delete playlist?</AlertDialogTitle>
              <AlertDialogDescription>"{playlist.name}" will be permanently removed. This cannot be undone.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={handleDelete} className="bg-destructive hover:bg-destructive/90" data-testid="playlist-delete-confirm">Delete</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>

      {/* Songs */}
      {localSongs.length === 0 ? (
        <div className="flex flex-col items-center py-16 text-center"><Music2 size={40} className="text-muted-foreground mb-3" /><p className="text-muted-foreground">No songs yet. Add some from search or your library.</p></div>
      ) : (
        <div data-testid="playlist-songs">
          {localSongs.map((song, i) => (
            <div key={`${song.id}-${i}`} draggable
              onDragStart={() => setDragIndex(i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => onDrop(i)}
              className={`flex items-center gap-1 ${dragIndex === i ? "opacity-50" : ""}`}
              data-testid={`playlist-song-${i}`}>
              <GripVertical size={16} className="text-muted-foreground cursor-grab shrink-0 opacity-40 hover:opacity-100 hidden md:block" />
              <div className="flex-1 min-w-0">
                <SongRow song={song} list={localSongs} index={i} number={i + 1}
                  onRemove={() => handleRemove(song)} removeLabel="Remove from playlist" testid={`playlist-row-${i}`} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
