import React, { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { useUI } from "@/context/UIContext";
import { useData } from "@/context/DataContext";

export function CreatePlaylistModal() {
  const { createPlaylistOpen, setCreatePlaylistOpen } = useUI();
  const { createPlaylist } = useData();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);

  const close = () => {
    setCreatePlaylistOpen(false);
    setName("");
    setDescription("");
  };

  const submit = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      await createPlaylist(name.trim(), description.trim());
      close();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={createPlaylistOpen} onOpenChange={(o) => !o && close()}>
      <DialogContent
        className="bg-card border-border sm:max-w-md"
        data-testid="create-playlist-modal"
      >
        <DialogHeader>
          <DialogTitle className="font-display text-xl">Create Playlist</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div>
            <label className="text-sm font-medium mb-1.5 block">Name</label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="My Playlist"
              autoFocus
              onKeyDown={(e) => e.key === "Enter" && submit()}
              data-testid="create-playlist-name"
            />
          </div>
          <div>
            <label className="text-sm font-medium mb-1.5 block">
              Description <span className="text-muted-foreground">(optional)</span>
            </label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What's this playlist about?"
              data-testid="create-playlist-desc"
            />
          </div>
        </div>
        <DialogFooter>
          <Button
            variant="ghost"
            onClick={close}
            data-testid="create-playlist-cancel"
            className="cursor-pointer"
          >
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={!name.trim() || saving}
            className="bg-primary hover:bg-primary/90 rounded-full cursor-pointer"
            data-testid="create-playlist-submit"
          >
            {saving ? "Creating..." : "Create"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default CreatePlaylistModal;
