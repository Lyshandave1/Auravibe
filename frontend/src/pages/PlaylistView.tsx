import { useEffect, useState, useMemo, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { api, resolveUrl } from "@/lib/api";
import { useData } from "@/context/DataContext";
import { usePlayer } from "@/context/PlayerContext";
import { useUI } from "@/context/UIContext";
import { SongRow } from "@/components/SongRow";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Play,
  Shuffle,
  Pencil,
  Trash2,
  Music2,
  Loader2,
  GripVertical,
  Search,
  Plus,
  Check,
  Sparkles,
  X,
  ListPlus,
  MoreHorizontal,
  Share2,
} from "lucide-react";
import { formatTotalDuration, formatTime } from "@/lib/format";
import { prewarmDesktopTracks } from "@/lib/prewarm";
import { Song, Playlist } from "@/types";

export default function PlaylistView() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const {
    playlists,
    addToPlaylist,
    removeFromPlaylist,
    deletePlaylist,
    reorderPlaylist,
    favorites,
  } = useData();
  const { playCollection, addToQueue } = usePlayer();
  const { openRename } = useUI();
  const cached = playlists.find((p) => p.id === id);
  const [playlist, setPlaylist] = useState<Playlist | null>(() => cached || null);
  const [loading, setLoading] = useState(!cached);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [localSongs, setLocalSongs] = useState<Song[]>(() => cached?.songs || []);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Song[]>([]);
  const [searching, setSearching] = useState(false);
  const [recommended, setRecommended] = useState<Song[]>([]);
  const [loadingRecs, setLoadingRecs] = useState(false);

  const hasCachedRef = useRef(Boolean(cached));
  hasCachedRef.current = Boolean(cached);

  useEffect(() => {
    let alive = true;
    if (!id || id === "undefined") {
      setPlaylist(null);
      setLoading(false);
      return;
    }
    // SWR: NEVER flash a loading spinner if this playlist is already cached in DataContext!
    if (!hasCachedRef.current) {
      setLoading(true);
    }
    api
      .get(`/playlists/${id}`)
      .then((r) => {
        if (alive) {
          setPlaylist(r.data);
          const nextSongs = r.data.songs || [];
          setLocalSongs(nextSongs);
          if (nextSongs.length > 0) prewarmDesktopTracks(nextSongs, 8);
        }
      })
      .catch(() => {
        if (alive && !hasCachedRef.current) setPlaylist(null);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [id]);

  useEffect(() => {
    if (localSongs.length > 0) {
      prewarmDesktopTracks(localSongs, 8);
    }
  }, [id, localSongs]);

  useEffect(() => {
    if (cached && id && id !== "undefined") {
      setPlaylist(cached);
      setLocalSongs(cached.songs || []);
    }
  }, [cached, id]);

  useEffect(() => {
    if (favorites && favorites.length >= 4) {
      setRecommended(favorites.slice(0, 10));
    } else {
      setLoadingRecs(true);
      api
        .get("/music/search", { params: { q: "hits" } })
        .then((r) => {
          if (r.data?.songs) setRecommended(r.data.songs.slice(0, 8));
        })
        .catch(() => { })
        .finally(() => setLoadingRecs(false));
    }
  }, [favorites]);

  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = setTimeout(() => {
      api
        .get("/music/search", { params: { q: searchQuery.trim() } })
        .then((r) => {
          setSearchResults(r.data?.songs || []);
        })
        .catch(() => {
          setSearchResults([]);
        })
        .finally(() => setSearching(false));
    }, 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const existingSongIds = useMemo(() => new Set(localSongs.map((s) => s.id)), [localSongs]);

  if (loading)
    return (
      <div className="flex justify-center py-40">
        <Loader2 className="animate-spin text-primary" size={30} />
      </div>
    );
  if (!playlist || !id || id === "undefined")
    return <div className="py-40 text-center text-muted-foreground">Playlist not found</div>;

  const cover = playlist?.cover_url || playlist?.coverUrl || localSongs[0]?.coverUrl;

  const handleAddSong = async (song: Song) => {
    setLocalSongs((prev) => (prev.some((s) => s.id === song.id) ? prev : [...prev, song]));
    try {
      const updated = await addToPlaylist(id, song);
      if (updated?.songs) {
        setLocalSongs(updated.songs);
      }
    } catch (e) {
      console.error("Failed to add song to playlist:", e);
      setLocalSongs((prev) => prev.filter((s) => s.id !== song.id));
    }
  };

  const handleRemove = async (song: Song) => {
    setLocalSongs((prev) => prev.filter((s) => s.id !== song.id));
    try {
      const updated = await removeFromPlaylist(id, song.id);
      if (updated?.songs) {
        setLocalSongs(updated.songs);
      }
    } catch (e) {
      console.error("Failed to remove song:", e);
    }
  };

  const handleShare = () => {
    try {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(window.location.href);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch { }
  };

  const handleAddAllToQueue = () => {
    if (!localSongs.length) return;
    localSongs.forEach((song) => addToQueue(song, true));
    toast.success(`Added ${localSongs.length} ${localSongs.length === 1 ? "song" : "songs"} to queue`);
  };

  const handleDelete = async () => {
    await deletePlaylist(id);
    navigate("/library?tab=playlists");
  };

  const onDrop = (dropIndex: number) => {
    if (dragIndex == null || dragIndex === dropIndex) {
      setDragIndex(null);
      return;
    }
    const arr = [...localSongs];
    const [moved] = arr.splice(dragIndex, 1);
    arr.splice(dropIndex, 0, moved);
    setLocalSongs(arr);
    setDragIndex(null);
    reorderPlaylist(
      id,
      arr.map((s) => s.id)
    );
  };

  const songsToSuggest = searchQuery.trim() ? searchResults : recommended;

  return (
    <div data-testid="playlist-view" className="w-full pb-44">
      {/* Header */}
      <div className="flex flex-col md:flex-row gap-6 md:items-end mb-8">
        <div className="w-44 h-44 md:w-52 md:h-52 rounded-2xl overflow-hidden shrink-0 shadow-2xl bg-elevated flex items-center justify-center border border-border/50">
          {cover ? (
            <img
              src={resolveUrl(cover)}
              alt={playlist.name}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 text-muted-foreground/60">
              <Music2 size={54} />
              <span className="text-xs font-semibold uppercase tracking-wider">Empty Cover</span>
            </div>
          )}
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Playlist
          </p>
          <h1 className="font-display text-2xl sm:text-4xl md:text-5xl font-bold tracking-tight mt-2 break-words">
            {playlist.name}
          </h1>
          {playlist.description && (
            <p className="text-muted-foreground mt-3 max-w-xl text-sm leading-relaxed">
              {playlist.description}
            </p>
          )}
          <p className="text-sm text-muted-foreground mt-3 font-medium">
            {localSongs.length} {localSongs.length === 1 ? "song" : "songs"}{" "}
            {localSongs.length > 0 ? `· ${formatTotalDuration(localSongs)}` : ""}
          </p>
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 mb-8">
        <Button
          onClick={() => playCollection(localSongs, 0, false)}
          disabled={!localSongs.length}
          className="rounded-full gap-2 bg-primary hover:bg-primary/90 text-white font-semibold h-12 px-7 cursor-pointer disabled:opacity-40"
          data-testid="playlist-play"
        >
          <Play size={18} className="fill-current" /> Play
        </Button>
        <Button
          onClick={() => playCollection(localSongs, 0, true)}
          disabled={!localSongs.length}
          variant="outline"
          className="rounded-full gap-2 border-border h-12 px-6 cursor-pointer disabled:opacity-40"
          data-testid="playlist-shuffle"
        >
          <Shuffle size={18} /> Shuffle
        </Button>
        <button
          onClick={() => openRename(playlist)}
          data-testid="playlist-edit"
          className="p-3 rounded-full text-muted-foreground hover:text-foreground hover:bg-accent transition-colors cursor-pointer"
          aria-label="Edit playlist name"
        >
          <Pencil size={18} />
        </button>

        {/* 3-Dots Menu */}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button
              data-testid="playlist-more"
              className="p-3 rounded-full text-muted-foreground hover:text-foreground hover:bg-accent transition-colors cursor-pointer"
              aria-label="More playlist options"
            >
              <MoreHorizontal size={18} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            className="w-44 bg-popover/95 backdrop-blur-xl border-border z-[70] shadow-2xl rounded-xl p-1.5"
          >
            <DropdownMenuItem onClick={handleShare} className="gap-2.5 cursor-pointer rounded-lg">
              <Share2 size={16} /> {copied ? "Link copied!" : "Share playlist"}
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={handleAddAllToQueue}
              disabled={!localSongs.length}
              className="gap-2.5 cursor-pointer rounded-lg disabled:opacity-40"
            >
              <ListPlus size={16} /> Add to queue
            </DropdownMenuItem>
            <DropdownMenuSeparator className="my-1 bg-border/60" />
            <DropdownMenuItem
              onClick={() => setDeleteDialogOpen(true)}
              className="gap-2.5 cursor-pointer text-destructive focus:text-destructive focus:bg-destructive/10 rounded-lg font-medium"
            >
              <Trash2 size={16} /> Delete playlist
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Delete Playlist Confirmation Dialog */}
        <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
          <AlertDialogContent className="bg-card border-border">
            <AlertDialogHeader>
              <AlertDialogTitle>Delete playlist?</AlertDialogTitle>
              <AlertDialogDescription>
                "{playlist.name}" will be permanently removed. This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="cursor-pointer">Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleDelete}
                className="bg-destructive hover:bg-destructive/90 cursor-pointer"
                data-testid="playlist-delete-confirm"
              >
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>

      {/* Songs in Playlist */}
      {localSongs.length > 0 && (
        <div data-testid="playlist-songs" className="mb-14">
          <div className="grid grid-cols-[32px_1fr_auto] md:grid-cols-[32px_1fr_1fr_auto_auto] gap-3 md:gap-4 px-3 py-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground border-b border-border/40 mb-2">
            <span>#</span>
            <span>Title</span>
            <span className="hidden md:inline">Album</span>
            <span className="hidden md:inline text-right">Time</span>
            <span />
          </div>
          {localSongs.map((song, i) => (
            <div
              key={`${song.id}-${i}`}
              draggable
              onDragStart={() => setDragIndex(i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => onDrop(i)}
              className={`flex items-center gap-1 group/row ${dragIndex === i ? "opacity-50" : ""}`}
              data-testid={`playlist-song-${i}`}
            >
              <GripVertical
                size={16}
                className="text-muted-foreground cursor-grab shrink-0 opacity-40 hover:opacity-100 hidden md:block"
              />
              <div className="flex-1 min-w-0">
                <SongRow
                  song={song}
                  list={localSongs}
                  index={i}
                  number={i + 1}
                  onRemove={() => handleRemove(song)}
                  removeLabel="Remove from playlist"
                  testid={`playlist-row-${i}`}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Empty State Banner */}
      {localSongs.length === 0 && (
        <div className="rounded-2xl border border-dashed border-border/70 p-8 md:p-10 mb-10 bg-card/40 text-center flex flex-col items-center">
          <div className="w-14 h-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mb-4 shadow-inner">
            <ListPlus size={28} />
          </div>
          <h3 className="text-xl font-bold text-foreground">This playlist is empty</h3>
          <p className="text-sm text-muted-foreground max-w-md mt-2 mb-2 leading-relaxed">
            Find and add your favorite songs below to start building your custom playlist.
          </p>
        </div>
      )}

      {/* Spotify & Apple Music style "Find & Add Songs" section */}
      <div className="mt-8 pt-8 border-t border-border/50">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles size={18} className="text-primary" />
              <h2 className="text-xl font-bold font-display text-foreground">
                {localSongs.length === 0 ? "Find songs for your playlist" : "Add more songs"}
              </h2>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Search for artists or songs to add directly to this playlist.
            </p>
          </div>

          {/* Search bar */}
          <div className="relative w-full sm:w-80">
            <Search
              size={16}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="text"
              placeholder="Search songs or artists..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 pr-8 bg-card/60 border-border rounded-full h-10 text-sm focus-visible:ring-primary"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        {/* Loading Indicator */}
        {(searching || loadingRecs) && (
          <div className="flex items-center justify-center py-8 gap-2 text-sm text-muted-foreground">
            <Loader2 size={18} className="animate-spin text-primary" />
            <span>Searching songs...</span>
          </div>
        )}

        {/* Search / Recommended Song List */}
        {!searching && !loadingRecs && songsToSuggest.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {songsToSuggest.map((song) => {
              const isAdded = existingSongIds.has(song.id);
              return (
                <div
                  key={song.id}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-card/30 hover:bg-accent/60 border border-border/40 transition-colors group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-lg overflow-hidden bg-elevated flex items-center justify-center shrink-0 shadow-sm">
                      {resolveUrl(song.coverUrl) ? (
                        <img
                          src={resolveUrl(song.coverUrl)}
                          alt=""
                          onError={(e) => {
                            (e.currentTarget as HTMLElement).style.display = "none";
                          }}
                          className="w-full h-full object-cover"
                        />
                      ) : null}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate text-foreground group-hover:text-primary transition-colors">
                        {song.title}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        {song.artist} {song.album ? `• ${song.album}` : ""}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 ml-3">
                    <span className="text-xs text-muted-foreground tabular-nums hidden sm:inline">
                      {formatTime(song.duration)}
                    </span>
                    {isAdded ? (
                      <button
                        onClick={() => handleRemove(song)}
                        aria-label="Remove from playlist"
                        title="In playlist (click to remove)"
                        className="w-7 h-7 rounded-full bg-primary hover:bg-primary/90 text-white flex items-center justify-center transition-all cursor-pointer hover:scale-105 active:scale-95 shrink-0"
                      >
                        <Check size={14} strokeWidth={2.5} />
                      </button>
                    ) : (
                      <button
                        onClick={() => handleAddSong(song)}
                        aria-label="Add to playlist"
                        title="Add to playlist"
                        className="w-7 h-7 rounded-full border border-border hover:border-foreground/40 text-muted-foreground hover:text-foreground hover:bg-accent dark:border-white/20 dark:hover:border-white dark:text-white/70 dark:hover:text-white dark:hover:bg-white/10 flex items-center justify-center transition-all cursor-pointer hover:scale-105 active:scale-95 shrink-0"
                      >
                        <Plus size={14} strokeWidth={2.2} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {!searching && searchQuery.trim() && searchResults.length === 0 && (
          <div className="py-8 text-center text-sm text-muted-foreground">
            No songs found for "{searchQuery}". Try searching for another artist or title.
          </div>
        )}
      </div>
    </div>
  );
}
