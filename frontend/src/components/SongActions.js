import { useNavigate } from "react-router-dom";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Play, ListPlus, ListEnd, Heart, MoreHorizontal, Trash2, User } from "lucide-react";
import { usePlayer } from "@/context/PlayerContext";
import { useData } from "@/context/DataContext";
import { useUI } from "@/context/UIContext";

export function SongActions({ song, contextList = null, contextIndex = null, onRemove = null, removeLabel = "Remove", trigger = null, testid = "song-menu" }) {
  const navigate = useNavigate();
  const { playSong, playNext, addToQueue } = usePlayer();
  const { isFavorite, toggleFavorite } = useData();
  const { openAddToPlaylist } = useUI();
  const liked = isFavorite(song.id);

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild data-testid={`${testid}-trigger`}>
        {trigger ? (
          trigger
        ) : (
          <button type="button" className="p-2 rounded-full text-muted-foreground hover:text-foreground hover:bg-accent transition-colors cursor-pointer" aria-label="More options">
            <MoreHorizontal size={18} />
          </button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56 bg-popover/95 backdrop-blur-xl border-border z-[70] shadow-2xl rounded-xl p-1.5" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuItem data-testid="menu-play" onClick={() => playSong(song, contextList, contextIndex)} className="gap-2.5 cursor-pointer rounded-lg">
          <Play size={15} /> Play
        </DropdownMenuItem>
        <DropdownMenuItem data-testid="menu-play-next" onClick={() => playNext(song)} className="gap-2.5 cursor-pointer rounded-lg">
          <ListEnd size={15} /> Play next
        </DropdownMenuItem>
        <DropdownMenuItem data-testid="menu-add-queue" onClick={() => addToQueue(song)} className="gap-2.5 cursor-pointer rounded-lg">
          <ListPlus size={15} /> Add to queue
        </DropdownMenuItem>
        <DropdownMenuSeparator className="my-1 bg-border/60" />
        <DropdownMenuItem data-testid="menu-add-playlist" onClick={() => openAddToPlaylist(song)} className="gap-2.5 cursor-pointer rounded-lg">
          <ListPlus size={15} /> Add to playlist
        </DropdownMenuItem>
        <DropdownMenuItem data-testid="menu-like" onClick={() => toggleFavorite(song)} className="gap-2.5 cursor-pointer rounded-lg">
          <Heart size={15} className={liked ? "fill-primary text-primary" : ""} /> {liked ? "Remove from favorites" : "Save to favorites"}
        </DropdownMenuItem>
        {song.artist && (
          <DropdownMenuItem onClick={() => navigate(`/artist/${encodeURIComponent(song.artist)}`)} className="gap-2.5 cursor-pointer rounded-lg">
            <User size={15} /> Go to artist
          </DropdownMenuItem>
        )}
        {onRemove && (
          <>
            <DropdownMenuSeparator className="my-1 bg-border/60" />
            <DropdownMenuItem data-testid="menu-remove" onClick={onRemove} className="gap-2.5 cursor-pointer text-destructive focus:text-destructive focus:bg-destructive/10 rounded-lg font-medium">
              <Trash2 size={15} /> {removeLabel}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
