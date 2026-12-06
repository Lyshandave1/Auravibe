import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useUI } from "@/context/UIContext";
import { useData } from "@/context/DataContext";
import { api } from "@/lib/api";
import { useState, useRef } from "react";
import { UploadCloud, Music, Image as ImageIcon, CheckCircle2, X, Loader2 } from "lucide-react";
import { toast } from "sonner";

export function UploadModal() {
  const { uploadOpen, setUploadOpen } = useUI();
  const { addUpload } = useData();
  const [audio, setAudio] = useState(null);
  const [cover, setCover] = useState(null);
  const [coverPreview, setCoverPreview] = useState("");
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [album, setAlbum] = useState("");
  const [genre, setGenre] = useState("");
  const [lyrics, setLyrics] = useState("");
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("idle"); // idle | uploading | success | error
  const audioInput = useRef(null);
  const coverInput = useRef(null);

  const reset = () => {
    setAudio(null); setCover(null); setCoverPreview(""); setTitle(""); setArtist("");
    setAlbum(""); setGenre(""); setLyrics(""); setProgress(0); setStatus("idle");
  };
  const close = () => { setUploadOpen(false); setTimeout(reset, 300); };

  const onAudio = (f) => {
    if (!f) return;
    if (!f.type.startsWith("audio/")) { toast.error("Please select an audio file"); return; }
    if (f.size > 25 * 1024 * 1024) { toast.error("File too large (max 25MB)"); return; }
    setAudio(f);
    if (!title) setTitle(f.name.replace(/\.[^.]+$/, ""));
  };
  const onCover = (f) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) { toast.error("Please select an image file"); return; }
    setCover(f);
    setCoverPreview(URL.createObjectURL(f));
  };

  const submit = async () => {
    if (!audio) { toast.error("Please choose an audio file"); return; }
    if (!title.trim() || !artist.trim()) { toast.error("Title and artist are required"); return; }
    setStatus("uploading");
    const fd = new FormData();
    fd.append("audio", audio);
    if (cover) fd.append("cover", cover);
    fd.append("title", title.trim());
    fd.append("artist", artist.trim());
    fd.append("album", album.trim());
    fd.append("genre", genre.trim());
    fd.append("lyrics", lyrics.trim());
    try {
      const res = await api.post("/upload", fd, {
        headers: { "Content-Type": "multipart/form-data" },
        onUploadProgress: (e) => setProgress(Math.round((e.loaded / (e.total || 1)) * 100)),
      });
      addUpload(res.data);
      setStatus("success");
      toast.success("Upload successful", { description: `${title} added to your library` });
      setTimeout(close, 1400);
    } catch (e) {
      setStatus("error");
      toast.error("Upload failed", { description: "Please try again" });
    }
  };

  return (
    <Dialog open={uploadOpen} onOpenChange={(o) => !o && close()}>
      <DialogContent className="bg-card border-border sm:max-w-lg max-h-[90vh] overflow-y-auto" data-testid="upload-modal">
        <DialogHeader><DialogTitle className="font-display text-xl">Upload Music</DialogTitle></DialogHeader>

        {status === "success" ? (
          <div className="flex flex-col items-center py-10" data-testid="upload-success">
            <CheckCircle2 size={56} className="text-primary mb-4" />
            <p className="font-display text-lg font-semibold">Upload Complete</p>
            <p className="text-sm text-muted-foreground mt-1">{title} is now in your library</p>
          </div>
        ) : (
          <div className="space-y-4 py-1">
            <input ref={audioInput} type="file" accept="audio/*" hidden onChange={(e) => onAudio(e.target.files?.[0])} data-testid="upload-audio-input" />
            <input ref={coverInput} type="file" accept="image/*" hidden onChange={(e) => onCover(e.target.files?.[0])} data-testid="upload-cover-input" />

            <div className="flex gap-4">
              <button onClick={() => coverInput.current?.click()} data-testid="upload-cover-btn"
                className="w-24 h-24 shrink-0 rounded-xl border-2 border-dashed border-border hover:border-primary flex items-center justify-center overflow-hidden bg-elevated transition-colors">
                {coverPreview ? <img src={coverPreview} alt="cover" className="w-full h-full object-cover" /> : <ImageIcon size={22} className="text-muted-foreground" />}
              </button>
              <button onClick={() => audioInput.current?.click()} data-testid="upload-audio-btn"
                className="flex-1 rounded-xl border-2 border-dashed border-border hover:border-primary flex flex-col items-center justify-center gap-1 py-4 bg-elevated transition-colors">
                {audio ? <Music size={22} className="text-primary" /> : <UploadCloud size={22} className="text-muted-foreground" />}
                <span className="text-sm font-medium truncate max-w-[200px] px-2">{audio ? audio.name : "Choose audio file"}</span>
                <span className="text-xs text-muted-foreground">MP3, WAV, M4A — max 25MB</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="text-sm font-medium mb-1 block">Title *</label>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} data-testid="upload-title" />
              </div>
              <div>
                <label className="text-sm font-medium mb-1 block">Artist *</label>
                <Input value={artist} onChange={(e) => setArtist(e.target.value)} data-testid="upload-artist" />
              </div>
              <div>
                <label className="text-sm font-medium mb-1 block">Album</label>
                <Input value={album} onChange={(e) => setAlbum(e.target.value)} data-testid="upload-album" />
              </div>
              <div className="col-span-2">
                <label className="text-sm font-medium mb-1 block">Genre</label>
                <Input value={genre} onChange={(e) => setGenre(e.target.value)} data-testid="upload-genre" />
              </div>
              <div className="col-span-2">
                <label className="text-sm font-medium mb-1 block">Lyrics (optional)</label>
                <textarea
                  value={lyrics}
                  onChange={(e) => setLyrics(e.target.value)}
                  rows={5}
                  placeholder="Paste plain lyrics or timestamped LRC lines"
                  data-testid="upload-lyrics"
                  className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring resize-y"
                />
              </div>
            </div>

            {status === "uploading" && (
              <div className="w-full h-2 rounded-full bg-elevated overflow-hidden" data-testid="upload-progress">
                <div className="h-full bg-primary transition-all" style={{ width: `${progress}%` }} />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" onClick={close}>Cancel</Button>
              <Button onClick={submit} disabled={status === "uploading"} className="bg-primary hover:bg-primary/90 rounded-full" data-testid="upload-submit">
                {status === "uploading" ? <><Loader2 size={16} className="animate-spin mr-1" /> Uploading {progress}%</> : "Upload"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
