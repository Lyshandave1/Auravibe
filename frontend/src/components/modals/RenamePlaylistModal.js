import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { useUI } from "@/context/UIContext";
import { useData } from "@/context/DataContext";
import { useState, useEffect } from "react";
import { resolveUrl } from "@/lib/api";
import { Music2 } from "lucide-react";

export function RenamePlaylistModal() {
  const { renamePlaylist, setRenamePlaylist } = useUI();
  const { playlists, updatePlaylist } = useData();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);

  // Get the most up-to-date playlist object with its tracks
  const currentPlaylist = playlists.find((p) => p.id === renamePlaylist?.id) || renamePlaylist;
  const cover = currentPlaylist?.songs?.[0]?.coverUrl;

  useEffect(() => {
    if (renamePlaylist) {
      setName(renamePlaylist.name);
      setDescription(renamePlaylist.description || "");
    }
  }, [renamePlaylist]);

  const close = () => setRenamePlaylist(null);

  const submit = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      await updatePlaylist(renamePlaylist.id, {
        name: name.trim(),
        description: description.trim(),
      });
      close();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!renamePlaylist} onOpenChange={(o) => !o && close()}>
      <DialogContent className="bg-card border-border sm:max-w-xl p-6" data-testid="rename-playlist-modal">
        <DialogHeader>
          <DialogTitle className="font-display text-xl font-bold">Edit Playlist</DialogTitle>
        </DialogHeader>

        <div className="flex flex-col sm:flex-row gap-5 py-3">
          {/* Left: Album/Song Cover Art Preview */}
          <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-2xl overflow-hidden bg-elevated border border-border/60 shrink-0 shadow-lg flex items-center justify-center self-center sm:self-start">
            {cover ? (
              <img
                src={resolveUrl(cover)}
                alt={name || "Playlist cover"}
                className="w-full h-full object-cover shadow-inner"
              />
            ) : (
              <div className="flex flex-col items-center justify-center gap-1.5 text-muted-foreground/60">
                <Music2 size={42} />
                <span className="text-[11px] font-mono uppercase tracking-wider">Empty Cover</span>
              </div>
            )}
          </div>

          {/* Right: Form Inputs */}
          <div className="flex-1 min-w-0 space-y-4">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5 block">
                Name
              </label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoFocus
                className="bg-card/60 border-border focus-visible:ring-primary h-10 text-sm"
                data-testid="rename-playlist-name"
              />
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5 block">
                Description
              </label>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Add an optional description"
                rows={3}
                className="bg-card/60 border-border focus-visible:ring-primary resize-none text-sm"
                data-testid="rename-playlist-desc"
              />
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="ghost" onClick={close} className="rounded-full cursor-pointer">
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={!name.trim() || saving}
            className="bg-primary hover:bg-primary/90 text-white rounded-full px-6 font-semibold cursor-pointer disabled:opacity-40"
            data-testid="rename-playlist-submit"
          >
            {saving ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
