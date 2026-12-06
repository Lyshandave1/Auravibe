import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { useUI } from "@/context/UIContext";
import { useData } from "@/context/DataContext";
import { useState, useEffect } from "react";

export function RenamePlaylistModal() {
  const { renamePlaylist, setRenamePlaylist } = useUI();
  const { updatePlaylist } = useData();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (renamePlaylist) { setName(renamePlaylist.name); setDescription(renamePlaylist.description || ""); }
  }, [renamePlaylist]);

  const close = () => setRenamePlaylist(null);
  const submit = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try { await updatePlaylist(renamePlaylist.id, { name: name.trim(), description: description.trim() }); close(); }
    finally { setSaving(false); }
  };

  return (
    <Dialog open={!!renamePlaylist} onOpenChange={(o) => !o && close()}>
      <DialogContent className="bg-card border-border sm:max-w-md" data-testid="rename-playlist-modal">
        <DialogHeader><DialogTitle className="font-display text-xl">Edit Playlist</DialogTitle></DialogHeader>
        <div className="space-y-4 py-2">
          <div>
            <label className="text-sm font-medium mb-1.5 block">Name</label>
            <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus data-testid="rename-playlist-name" />
          </div>
          <div>
            <label className="text-sm font-medium mb-1.5 block">Description</label>
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} data-testid="rename-playlist-desc" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={close}>Cancel</Button>
          <Button onClick={submit} disabled={!name.trim() || saving} className="bg-primary hover:bg-primary/90 rounded-full" data-testid="rename-playlist-submit">
            {saving ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
