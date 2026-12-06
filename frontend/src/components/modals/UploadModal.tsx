import { useState, useRef } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useUI } from "@/context/UIContext";
import { useData } from "@/context/DataContext";
import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";
import { UploadCloud, Music, Image as ImageIcon, CheckCircle2, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";

export function UploadModal() {
  const { uploadOpen, setUploadOpen, openPremium } = useUI();
  const { uploads, addUpload } = useData();
  const { user } = useAuth();
  const isPro = !!user?.isPro || user?.plan === "premium";
  const [audio, setAudio] = useState<File | null>(null);
  const [cover, setCover] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState("");
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [album, setAlbum] = useState("");
  const [genre, setGenre] = useState("");
  const [lyrics, setLyrics] = useState("");
  const [duration, setDuration] = useState(0);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState<"idle" | "uploading" | "success" | "error">("idle");
  const audioInput = useRef<HTMLInputElement | null>(null);
  const coverInput = useRef<HTMLInputElement | null>(null);

  const reset = () => {
    setAudio(null);
    setCover(null);
    setCoverPreview((prev) => {
      if (prev && prev.startsWith("blob:")) {
        try {
          URL.revokeObjectURL(prev);
        } catch {}
      }
      return "";
    });
    setTitle("");
    setArtist("");
    setAlbum("");
    setGenre("");
    setLyrics("");
    setDuration(0);
    setProgress(0);
    setStatus("idle");
  };
  const close = () => {
    setUploadOpen(false);
    setTimeout(reset, 300);
  };

  const onAudio = (f?: File) => {
    if (!f) return;
    if (!f.type.startsWith("audio/")) {
      toast.error("Please select an audio file");
      return;
    }
    if (f.size > 25 * 1024 * 1024) {
      toast.error("File too large (max 25MB)");
      return;
    }
    setAudio(f);
    setDuration(0);
    if (!title) setTitle(f.name.replace(/\.[^.]+$/, ""));

    // Probe audio track duration via temporary Audio object so uploads display accurate length instead of 0:00
    try {
      const probeUrl = URL.createObjectURL(f);
      const probeAudio = new Audio();
      probeAudio.preload = "metadata";
      const cleanup = () => {
        probeAudio.onloadedmetadata = null;
        probeAudio.onerror = null;
        try {
          URL.revokeObjectURL(probeUrl);
        } catch {}
      };
      probeAudio.onloadedmetadata = () => {
        if (Number.isFinite(probeAudio.duration) && probeAudio.duration > 0) {
          setDuration(Math.round(probeAudio.duration));
        }
        cleanup();
      };
      probeAudio.onerror = cleanup;
      probeAudio.src = probeUrl;
    } catch {}
  };

  const onCover = (f?: File) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) {
      toast.error("Please select an image file");
      return;
    }
    setCover(f);
    const nextUrl = URL.createObjectURL(f);
    setCoverPreview((prev) => {
      if (prev && prev.startsWith("blob:")) {
        try {
          URL.revokeObjectURL(prev);
        } catch {}
      }
      return nextUrl;
    });
  };

  const submit = async () => {
    if (!audio) {
      toast.error("Please choose an audio file");
      return;
    }
    if (!title.trim() || !artist.trim()) {
      toast.error("Title and artist are required");
      return;
    }

    if (!isPro && uploads.length >= 3) {
      toast.error("Upload limit reached (3/3 tracks). Upgrade to PRO for unlimited music uploads!");
      openPremium();
      return;
    }

    setStatus("uploading");
    const fd = new FormData();
    fd.append("audio", audio);
    if (cover) fd.append("cover", cover);
    fd.append("title", title.trim());
    fd.append("artist", artist.trim());
    fd.append("album", album.trim());
    fd.append("genre", genre.trim());
    fd.append("lyrics", lyrics.trim());
    fd.append("duration", String(duration || 0));
    try {
      const res = await api.post("/upload", fd, {
        headers: { "Content-Type": "multipart/form-data" },
        onUploadProgress: (e) => setProgress(Math.round((e.loaded / (e.total || 1)) * 100)),
      });
      addUpload(res.data);
      setStatus("success");
      toast.success("Upload successful", { description: `${title} added to your library` });
      setTimeout(close, 1400);
    } catch (err: any) {
      setStatus("error");
      if (err?.response?.status === 403) {
        toast.error(err.response.data?.detail || "Upload limit reached. Upgrade to PRO!");
        openPremium();
      } else {
        toast.error("Upload failed", { description: "Please try again" });
      }
    }
  };

  return (
    <Dialog open={uploadOpen} onOpenChange={(o) => !o && close()}>
      <DialogContent
        className="bg-card border-border sm:max-w-lg max-h-[90vh] overflow-y-auto"
        data-testid="upload-modal"
      >
        <DialogHeader>
          <div className="flex items-center justify-between pr-6">
            <DialogTitle className="font-display text-xl">Upload Music</DialogTitle>
            {isPro && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/25">
                <Sparkles size={11} className="text-primary" /> PRO UNLIMITED
              </span>
            )}
          </div>
        </DialogHeader>

        {status === "success" ? (
          <div className="flex flex-col items-center py-10" data-testid="upload-success">
            <CheckCircle2 size={56} className="text-primary mb-4" />
            <p className="font-display text-lg font-semibold">Upload Complete</p>
            <p className="text-sm text-muted-foreground mt-1">{title} is now in your library</p>
          </div>
        ) : (
          <div className="space-y-4 py-1">
            {!isPro && (
              <div className="flex items-center justify-between p-3 rounded-xl bg-gradient-to-r from-amber-500/10 to-yellow-500/10 border border-amber-500/20 text-xs text-amber-200/90">
                <div className="flex items-center gap-2">
                  <Sparkles size={15} className="text-amber-400 shrink-0" />
                  <span>
                    Free Plan: <strong>{uploads.length}/3</strong> custom uploads used
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    close();
                    openPremium();
                  }}
                  className="px-2.5 py-1 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-black rounded-lg transition-colors cursor-pointer"
                >
                  Upgrade
                </button>
              </div>
            )}
            <input
              ref={audioInput}
              type="file"
              accept="audio/*"
              hidden
              onChange={(e) => onAudio(e.target.files?.[0])}
              data-testid="upload-audio-input"
            />
            <input
              ref={coverInput}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => onCover(e.target.files?.[0])}
              data-testid="upload-cover-input"
            />

            <div className="flex gap-4">
              <button
                onClick={() => coverInput.current?.click()}
                data-testid="upload-cover-btn"
                className="w-24 h-24 shrink-0 rounded-xl border-2 border-dashed border-border hover:border-primary flex items-center justify-center overflow-hidden bg-elevated transition-colors cursor-pointer"
              >
                {coverPreview ? (
                  <img src={coverPreview} alt="cover" className="w-full h-full object-cover" />
                ) : (
                  <ImageIcon size={22} className="text-muted-foreground" />
                )}
              </button>
              <button
                onClick={() => audioInput.current?.click()}
                data-testid="upload-audio-btn"
                className="flex-1 rounded-xl border-2 border-dashed border-border hover:border-primary flex flex-col items-center justify-center gap-1 py-4 bg-elevated transition-colors cursor-pointer"
              >
                {audio ? (
                  <Music size={22} className="text-primary" />
                ) : (
                  <UploadCloud size={22} className="text-muted-foreground" />
                )}
                <span className="text-sm font-medium truncate max-w-[200px] px-2">
                  {audio ? audio.name : "Choose audio file"}
                </span>
                <span className="text-xs text-muted-foreground">MP3, WAV, M4A — max 25MB</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="text-sm font-medium mb-1 block">Title *</label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  data-testid="upload-title"
                />
              </div>
              <div>
                <label className="text-sm font-medium mb-1 block">Artist *</label>
                <Input
                  value={artist}
                  onChange={(e) => setArtist(e.target.value)}
                  data-testid="upload-artist"
                />
              </div>
              <div>
                <label className="text-sm font-medium mb-1 block">Album</label>
                <Input
                  value={album}
                  onChange={(e) => setAlbum(e.target.value)}
                  data-testid="upload-album"
                />
              </div>
              <div className="col-span-2">
                <label className="text-sm font-medium mb-1 block">Genre</label>
                <Input
                  value={genre}
                  onChange={(e) => setGenre(e.target.value)}
                  data-testid="upload-genre"
                />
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
              <div
                className="w-full h-2 rounded-full bg-elevated overflow-hidden"
                data-testid="upload-progress"
              >
                <div
                  className="h-full bg-primary transition-all"
                  style={{ width: `${progress}%` }}
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" onClick={close} className="cursor-pointer">
                Cancel
              </Button>
              <Button
                onClick={submit}
                disabled={status === "uploading"}
                className="bg-primary hover:bg-primary/90 rounded-full cursor-pointer"
                data-testid="upload-submit"
              >
                {status === "uploading" ? (
                  <>
                    <Loader2 size={16} className="animate-spin mr-1" /> Uploading {progress}%
                  </>
                ) : (
                  "Upload"
                )}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default UploadModal;
