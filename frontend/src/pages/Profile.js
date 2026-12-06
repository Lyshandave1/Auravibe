import { useEffect, useState, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { api, resolveUrl } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { usePlayer } from "@/context/PlayerContext";
import { useLanguage } from "@/context/LanguageContext";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Rail } from "@/components/Rail";
import { SongRow } from "@/components/SongRow";
import { AlbumCard } from "@/components/cards/AlbumCard";
import { PlaylistCard } from "@/components/cards/PlaylistCard";
import { Pencil, Heart, ListMusic, Play, TrendingUp, Loader2, MapPin, Calendar, Camera, Eye, X, ChevronRight, Clock, Settings, RefreshCw, LogOut } from "lucide-react";
import { toast } from "sonner";

export default function Profile() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { user, setUser, logout, switchAccount } = useAuth();
  const { favorites, playlists, history } = useData();
  const [stats, setStats] = useState(null);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(user?.name || "");
  const [bio, setBio] = useState(user?.bio || "");
  const [saving, setSaving] = useState(false);
  const [viewAvatarOpen, setViewAvatarOpen] = useState(false);
  const [uploadingPic, setUploadingPic] = useState(false);
  const fileInputRef = useRef(null);

  const getFallbackLocation = () => {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
      if (tz.includes("Manila") || tz.includes("Philippines")) return "Philippines";
      if (tz.includes("Tokyo") || tz.includes("Japan")) return "Japan";
      if (tz.includes("Singapore")) return "Singapore";
      if (tz.includes("Seoul") || tz.includes("Korea")) return "South Korea";
      if (tz.includes("New_York") || tz.includes("Los_Angeles") || tz.includes("Chicago") || tz.includes("America")) return "United States";
      if (tz.includes("London") || tz.includes("Europe")) return "United Kingdom";
      if (tz.includes("Sydney") || tz.includes("Australia")) return "Australia";
      const parts = tz.split("/");
      if (parts.length > 1) return parts[parts.length - 1].replace(/_/g, " ");
    } catch {}
    return "Philippines";
  };

  const [userCountry, setUserCountry] = useState(() => {
    return localStorage.getItem("av_user_country") || getFallbackLocation();
  });

  // Auto-detect real location dynamically from backend Geo-IP API
  useEffect(() => {
    api.get("/geo/location")
      .then((res) => {
        const country = res.data?.country;
        if (country && country !== "Unknown") {
          setUserCountry(country);
          try { localStorage.setItem("av_user_country", country); } catch {}
        }
      })
      .catch(() => {
        // Fallback: direct query to public API
        fetch("https://ipwho.is/")
          .then((r) => r.json())
          .then((d) => {
            if (d?.country) {
              setUserCountry(d.country);
              try { localStorage.setItem("av_user_country", d.country); } catch {}
            }
          })
          .catch(() => {});
      });
  }, []);

  const detectedLocation = userCountry || getFallbackLocation();

  // Format real joined date dynamically from user.created_at timestamp
  const joinedDate = useMemo(() => {
    if (!user?.created_at) return new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" });
    try {
      const d = new Date(user.created_at);
      if (isNaN(d.getTime())) return new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" });
      return d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    } catch {
      return new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" });
    }
  }, [user?.created_at]);

  useEffect(() => { 
    api.get("/stats").then((r) => setStats(r.data)).catch(() => {}); 
  }, [history, favorites, playlists]);

  const recentSongs = (() => {
    const seen = new Set(); const out = [];
    for (const h of history) { if (!seen.has(h.song.id)) { seen.add(h.song.id); out.push(h.song); } if (out.length >= 10) break; }
    return out;
  })();

  const save = async () => {
    setSaving(true);
    try {
      const res = await api.put("/profile", { name: name.trim(), bio: bio.trim() });
      setUser(res.data);
      setEditing(false);
      toast.success("Profile updated");
    } catch { 
      toast.error("Could not update profile"); 
    } finally { 
      setSaving(false); 
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please select a valid image file");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Image file too large (max 10MB)");
      return;
    }

    setUploadingPic(true);
    const fd = new FormData();
    fd.append("file", file);

    try {
      const res = await api.post("/profile/picture", fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setUser(res.data);
      toast.success("Profile picture updated!");
    } catch {
      toast.error("Failed to upload profile picture");
    } finally {
      setUploadingPic(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  if (!user) return null;
  const initials = (user.name || "U").slice(0, 2).toUpperCase();
  const avatarUrl = user.picture ? resolveUrl(user.picture) : null;

  const StatCard = ({ icon: Icon, label, value }) => (
    <div className="bg-card border border-border rounded-xl p-4 flex items-center gap-3">
      <div className="w-10 h-10 rounded-lg bg-primary/15 flex items-center justify-center"><Icon size={18} className="text-primary" /></div>
      <div><p className="font-display text-xl font-bold">{value}</p><p className="text-xs text-muted-foreground">{label}</p></div>
    </div>
  );

  return (
    <div data-testid="profile-page" className="w-full">
      <input 
        type="file" 
        ref={fileInputRef} 
        onChange={handleFileChange} 
        accept="image/*" 
        className="hidden" 
      />

      {/* Header - Left-aligned avatar and info on both mobile and desktop */}
      <div className="flex flex-row gap-4 sm:gap-6 md:gap-8 items-start mb-6 sm:mb-10 pt-2 sm:pt-4 text-left">
        <div className="relative shrink-0">
          <Avatar 
            onClick={() => setViewAvatarOpen(true)}
            className="w-20 h-20 sm:w-28 sm:h-28 md:w-36 md:h-36 border border-border/80 shadow-md cursor-pointer hover:opacity-90 transition-opacity"
            title="Click to view photo"
          >
            <AvatarImage src={avatarUrl} alt={user.name} />
            <AvatarFallback className="bg-primary text-primary-foreground text-xl sm:text-3xl md:text-4xl font-bold">{initials}</AvatarFallback>
          </Avatar>

          {/* Camera Button for Changing Picture */}
          <button 
            onClick={(e) => { e.stopPropagation(); fileInputRef.current?.click(); }}
            disabled={uploadingPic}
            className="absolute bottom-0 right-0 p-1.5 sm:p-2 md:p-2.5 rounded-full bg-primary hover:bg-primary/90 text-white shadow-lg border-2 border-background cursor-pointer hover:scale-110 active:scale-95 transition-all"
            title="Change photo"
          >
            {uploadingPic ? <Loader2 size={12} className="animate-spin" /> : <Camera size={12} className="sm:w-3.5 sm:h-3.5" />}
          </button>
        </div>

        <div className="flex-1 min-w-0 pt-0.5 sm:pt-1 md:pt-2 w-full flex flex-col items-start text-left">
          <div className="space-y-1.5 sm:space-y-2 w-full flex flex-col items-start">
            <div>
              <h1 className="font-display text-xl sm:text-3xl md:text-5xl font-bold tracking-tight">{user.name}</h1>
              <p className="text-muted-foreground text-[11px] sm:text-sm mt-0.5">{user.email}</p>
            </div>
            
            {user.bio && <p className="text-xs sm:text-sm text-foreground/90 max-w-xl font-normal leading-relaxed">{user.bio}</p>}

            <div className="flex flex-row items-center gap-2 text-[10.5px] sm:text-xs text-muted-foreground pt-0.5 whitespace-nowrap overflow-hidden">
              <div className="flex items-center gap-1 shrink-0">
                <MapPin size={11} className="text-primary shrink-0" />
                <span className="truncate max-w-[130px] sm:max-w-[200px] text-foreground/80">{detectedLocation}</span>
              </div>
              <span className="text-border shrink-0">•</span>
              <div className="flex items-center gap-1 shrink-0">
                <Calendar size={11} className="text-primary shrink-0" />
                <span className="text-foreground/80">Joined {joinedDate}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Stats - Hidden on mobile, visible on desktop */}
      <div className="hidden md:grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4 mb-8" data-testid="profile-stats">
        <StatCard icon={Play} label="Songs played" value={stats?.total_plays ?? 0} />
        <StatCard icon={Heart} label="Favorites" value={favorites.length} />
        <StatCard icon={ListMusic} label="Playlists" value={playlists.length} />
        <StatCard icon={TrendingUp} label="Top artists" value={stats?.top_artists?.length ?? 0} />
      </div>

      {/* Mobile-only Quick Account Actions */}
      <div className="md:hidden mb-10" data-testid="profile-account-actions">
        <h2 className="font-display text-lg md:text-xl font-bold mb-3 flex items-center gap-2">
          {t("account_actions", "Account & Settings")}
        </h2>
        <div className="bg-card/70 dark:bg-card/40 border border-border/70 rounded-2xl overflow-hidden backdrop-blur-md shadow-sm divide-y divide-border/50">
          <button
            onClick={() => navigate("/history")}
            data-testid="profile-action-history"
            className="w-full flex items-center justify-between px-4 py-3.5 hover:bg-accent/60 active:bg-accent transition-colors text-left group cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center text-primary group-hover:scale-105 transition-transform">
                <Clock size={18} />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">Listening History</p>
                <p className="text-xs text-muted-foreground">View and manage songs you played</p>
              </div>
            </div>
            <ChevronRight size={18} className="text-muted-foreground/60 group-hover:text-foreground group-hover:translate-x-0.5 transition-all shrink-0" />
          </button>

          <button
            onClick={() => navigate("/settings")}
            data-testid="profile-action-settings"
            className="w-full flex items-center justify-between px-4 py-3.5 hover:bg-accent/60 active:bg-accent transition-colors text-left group cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center text-primary group-hover:scale-105 transition-transform">
                <Settings size={18} />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">Settings</p>
                <p className="text-xs text-muted-foreground">Theme, audio quality, and preferences</p>
              </div>
            </div>
            <ChevronRight size={18} className="text-muted-foreground/60 group-hover:text-foreground group-hover:translate-x-0.5 transition-all shrink-0" />
          </button>

          <button
            onClick={switchAccount}
            data-testid="profile-action-switch"
            className="w-full flex items-center justify-between px-4 py-3.5 hover:bg-accent/60 active:bg-accent transition-colors text-left group cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center text-primary group-hover:scale-105 transition-transform">
                <RefreshCw size={18} />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">Switch Account</p>
                <p className="text-xs text-muted-foreground">Log in with another account</p>
              </div>
            </div>
            <ChevronRight size={18} className="text-muted-foreground/60 group-hover:text-foreground group-hover:translate-x-0.5 transition-all shrink-0" />
          </button>

          <button
            onClick={logout}
            data-testid="profile-action-signout"
            className="w-full flex items-center justify-between px-4 py-3.5 hover:bg-destructive/10 active:bg-destructive/15 transition-colors text-left group cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-destructive/10 flex items-center justify-center text-destructive group-hover:scale-105 transition-transform">
                <LogOut size={18} />
              </div>
              <div>
                <p className="text-sm font-semibold text-destructive">Sign Out</p>
                <p className="text-xs text-muted-foreground">Log out from this device</p>
              </div>
            </div>
            <ChevronRight size={18} className="text-destructive/60 group-hover:text-destructive group-hover:translate-x-0.5 transition-all shrink-0" />
          </button>
        </div>
      </div>

      {stats?.top_artists?.length > 0 && (
        <div className="mb-10 hidden md:block">
          <h2 className="font-display text-xl font-bold mb-4">Your Top Artists</h2>
          <div className="flex flex-wrap gap-2">
            {stats.top_artists.map((a, i) => (
              <div key={a.name} className="bg-accent rounded-full px-4 py-2 text-sm font-medium flex items-center gap-2">
                <span className="text-primary font-bold">#{i + 1}</span> {a.name} <span className="text-muted-foreground text-xs">({a.count})</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {favorites.length > 0 && (
        <div className="hidden md:block">
          <Rail title="Favorite Songs" seeAllHref="/library?tab=favorites" testid="profile-favorites">
            {favorites.slice(0, 10).map((s, i) => <AlbumCard key={s.id} song={s} list={favorites} index={i} testid={`profile-fav-${i}`} />)}
          </Rail>
        </div>
      )}

      {playlists.length > 0 && (
        <div className="hidden md:block">
          <Rail title="Your Playlists" seeAllHref="/library?tab=playlists" testid="profile-playlists">
            {playlists.map((pl) => <PlaylistCard key={pl.id} playlist={pl} testid={`profile-playlist-${pl.id}`} />)}
          </Rail>
        </div>
      )}

      {recentSongs.length > 0 && (
        <div className="hidden md:block">
          <Rail title="Recently Played" seeAllHref="/library?tab=recent" testid="profile-recent">
            {recentSongs.slice(0, 10).map((s, i) => <AlbumCard key={s.id} song={s} list={recentSongs} index={i} testid={`profile-recent-${i}`} />)}
          </Rail>
        </div>
      )}

      {/* View Avatar Modal */}
      <Dialog open={viewAvatarOpen} onOpenChange={setViewAvatarOpen}>
        <DialogContent className="bg-card/95 backdrop-blur-2xl border-border sm:max-w-md p-6 flex flex-col items-center">
          <DialogHeader className="w-full text-center">
            <DialogTitle className="font-display text-xl text-center">{user.name}</DialogTitle>
          </DialogHeader>
          <div className="relative mt-4 w-72 h-72 sm:w-80 sm:h-80 rounded-full overflow-hidden border-4 border-primary/30 shadow-2xl bg-black/40 flex items-center justify-center">
            {avatarUrl ? (
              <img src={avatarUrl} alt={user.name} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full bg-primary flex items-center justify-center text-7xl font-bold text-white">
                {initials}
              </div>
            )}
          </div>
          <div className="mt-6 w-full flex justify-center">
            <Button 
              onClick={() => { setViewAvatarOpen(false); fileInputRef.current?.click(); }} 
              className="rounded-full gap-2 bg-primary hover:bg-primary/90 text-sm font-medium px-6 py-2.5 shadow-lg hover:scale-105 transition-all"
            >
              <Camera size={16} /> Change Photo
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
