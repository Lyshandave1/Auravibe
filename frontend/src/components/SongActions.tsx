import React from "react";
import { useNavigate } from "react-router-dom";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { ListMusic, ListPlus, FolderPlus, Star, MoreHorizontal, Trash2, User, Share2 } from "lucide-react";
import { toast } from "sonner";
import { useData } from "@/context/DataContext";
import { useUI } from "@/context/UIContext";
import { usePlayer } from "@/context/PlayerContext";
import { prefetchArtistProfile } from "@/lib/artists";
import { Song } from "@/types";

export interface SongActionsProps {
  song: Song;
  onRemove?: (() => void) | null;
  removeLabel?: string;
  trigger?: React.ReactNode;
  testid?: string;
  onNavigate?: (() => void) | null;
}

function extractPrimaryArtistForNav(artistStr?: string): string {
  const raw = (artistStr || "").trim();
  if (!raw || /ben&ben/i.test(raw)) return raw;
  const primary = raw
    .split(/,\s*|;\s*|\s+(?:&|\/|\+|\bfeat\b\.?|\bfeaturing\b|\bft\b\.?|\bwith\b|\bx\b)\s+/i)[0]
    ?.trim();
  return primary && primary.length >= 2 ? primary : raw;
}

export function SongActions({
  song,
  onRemove = null,
  removeLabel = "Remove",
  trigger = null,
  testid = "song-menu",
  onNavigate = null,
}: SongActionsProps) {
  const navigate = useNavigate();
  const { isFavorite, toggleFavorite } = useData();
  const { openAddToPlaylist, setQueueOpen } = useUI();
  const { addToQueue } = usePlayer();
  const liked = isFavorite(song.id);

  const handleShare = () => {
    try {
      const shareUrl = `${window.location.origin}/search?q=${encodeURIComponent(song.title)}`;
      navigator.clipboard?.writeText(shareUrl);
      toast.success("Link copied to clipboard");
    } catch {
      toast.success(`Song: ${song.title} — ${song.artist}`);
    }
  };

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild data-testid={`${testid}-trigger`}>
        {trigger ? (
          trigger
        ) : (
          <button
            type="button"
            className="p-2 rounded-full text-muted-foreground hover:text-foreground hover:bg-accent transition-colors cursor-pointer"
            aria-label="More options"
          >
            <MoreHorizontal size={18} />
          </button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-56 bg-popover/95 backdrop-blur-xl border-border z-[75] shadow-2xl rounded-xl p-1.5"
        onClick={(e) => e.stopPropagation()}
      >
        <DropdownMenuItem
          data-testid="menu-queue"
          onClick={() => setQueueOpen(true)}
          className="gap-2.5 cursor-pointer rounded-lg"
        >
          <ListMusic size={15} /> Queue
        </DropdownMenuItem>
        <DropdownMenuItem
          data-testid="menu-add-queue"
          onClick={() => addToQueue(song)}
          className="gap-2.5 cursor-pointer rounded-lg"
        >
          <ListPlus size={15} /> Add to queue
        </DropdownMenuItem>
        <DropdownMenuItem
          data-testid="menu-add-playlist"
          onClick={() => openAddToPlaylist(song)}
          className="gap-2.5 cursor-pointer rounded-lg"
        >
          <FolderPlus size={15} /> Add to playlist
        </DropdownMenuItem>
        <DropdownMenuItem
          data-testid="menu-like"
          onClick={() => toggleFavorite(song)}
          className="gap-2.5 cursor-pointer rounded-lg"
        >
          <Star size={18} className={liked ? "fill-primary text-primary" : ""} />{" "}
          {liked ? "Remove from favorites" : "Save to favorites"}
        </DropdownMenuItem>
        {song.artist && (
          <DropdownMenuItem
            data-testid="menu-go-artist"
            onMouseEnter={() => {
              const targetArtist = extractPrimaryArtistForNav(song.artist);
              prefetchArtistProfile(targetArtist, { genre: song.genre });
            }}
            onClick={() => {
              onNavigate?.();
              const targetArtist = extractPrimaryArtistForNav(song.artist);
              prefetchArtistProfile(targetArtist, { genre: song.genre });
              navigate(`/artist/${encodeURIComponent(targetArtist)}`);
            }}
            className="gap-2.5 cursor-pointer rounded-lg"
          >
            <User size={15} /> Go to artist
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          data-testid="menu-share"
          onClick={handleShare}
          className="gap-2.5 cursor-pointer rounded-lg"
        >
          <Share2 size={15} /> Share song
        </DropdownMenuItem>
        {onRemove && (
          <>
            <DropdownMenuSeparator className="my-1 bg-border/60" />
            <DropdownMenuItem
              data-testid="menu-remove"
              onClick={onRemove}
              className="gap-2.5 cursor-pointer text-destructive focus:text-destructive focus:bg-destructive/10 rounded-lg font-medium"
            >
              <Trash2 size={15} /> {removeLabel}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
