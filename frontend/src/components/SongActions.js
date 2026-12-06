import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Play, ListPlus, ListEnd, Heart, MoreHorizontal, Trash2 } from "lucide-react";
import { usePlayer } from "@/context/PlayerContext";
import { useData } from "@/context/DataContext";
import { useUI } from "@/context/UIContext";

export function SongActions({ song, contextList = null, contextIndex = null, onRemove = null, removeLabel = "Remove", trigger = null, testid = "song-menu" }) {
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
          <button type="button" className="p-2 rounded-full text-muted-foreground hover:text-foreground hover:bg-accent transition-colors" aria-label="More options">
            <MoreHorizontal size={18} />
          </button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52 bg-popover/95 backdrop-blur-xl border-border z-[70] shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuItem data-testid="menu-play" onClick={() => playSong(song, contextList, contextIndex)} className="gap-2 cursor-pointer">
          <Play size={15} /> Play
        </DropdownMenuItem>
        <DropdownMenuItem data-testid="menu-play-next" onClick={() => playNext(song)} className="gap-2 cursor-pointer">
          <ListEnd size={15} /> Play next
        </DropdownMenuItem>
        <DropdownMenuItem data-testid="menu-add-queue" onClick={() => addToQueue(song)} className="gap-2 cursor-pointer">
          <ListPlus size={15} /> Add to queue
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem data-testid="menu-add-playlist" onClick={() => openAddToPlaylist(song)} className="gap-2 cursor-pointer">
          <ListPlus size={15} /> Add to playlist
        </DropdownMenuItem>
        <DropdownMenuItem data-testid="menu-like" onClick={() => toggleFavorite(song)} className="gap-2 cursor-pointer">
          <Heart size={15} className={liked ? "fill-primary text-primary" : ""} /> {liked ? "Remove from favorites" : "Add to favorites"}
        </DropdownMenuItem>
        {onRemove && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem data-testid="menu-remove" onClick={onRemove} className="gap-2 cursor-pointer text-destructive focus:text-destructive">
              <Trash2 size={15} /> {removeLabel}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
