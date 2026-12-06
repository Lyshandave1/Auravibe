import { useEffect, useState } from "react";
import { api, resolveUrl } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { usePlayer } from "@/context/PlayerContext";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Rail } from "@/components/Rail";
import { AlbumCard } from "@/components/cards/AlbumCard";
import { PlaylistCard } from "@/components/cards/PlaylistCard";
import { Pencil, Heart, ListMusic, Play, TrendingUp, Loader2 } from "lucide-react";
import { toast } from "sonner";

export default function Profile() {
  const { user, setUser } = useAuth();
  const { favorites, playlists, history } = useData();
  const [stats, setStats] = useState(null);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(user?.name || "");
  const [bio, setBio] = useState(user?.bio || "");
  const [saving, setSaving] = useState(false);

  useEffect(() => { api.get("/stats").then((r) => setStats(r.data)).catch(() => {}); }, [history, favorites, playlists]);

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
    } catch { toast.error("Could not update profile"); }
    finally { setSaving(false); }
  };

  if (!user) return null;
  const initials = (user.name || "U").slice(0, 2).toUpperCase();

  const StatCard = ({ icon: Icon, label, value }) => (
    <div className="bg-card border border-border rounded-xl p-4 flex items-center gap-3">
      <div className="w-10 h-10 rounded-lg bg-primary/15 flex items-center justify-center"><Icon size={18} className="text-primary" /></div>
      <div><p className="font-display text-xl font-bold">{value}</p><p className="text-xs text-muted-foreground">{label}</p></div>
    </div>
  );

  return (
    <div data-testid="profile-page" className="w-full">
      {/* Header */}
      <div className="flex flex-col md:flex-row gap-6 md:items-end mb-10">
        <Avatar className="w-32 h-32 border-2 border-border shadow-xl">
          <AvatarImage src={resolveUrl(user.picture)} alt={user.name} />
          <AvatarFallback className="bg-primary text-primary-foreground text-3xl">{initials}</AvatarFallback>
        </Avatar>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Profile</p>
          {editing ? (
            <div className="space-y-3 mt-2 max-w-md">
              <Input value={name} onChange={(e) => setName(e.target.value)} className="text-2xl font-bold h-12" data-testid="profile-name-input" />
              <Textarea value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Add a bio..." data-testid="profile-bio-input" />
              <div className="flex gap-2">
                <Button onClick={save} disabled={saving} className="rounded-full bg-primary hover:bg-primary/90" data-testid="profile-save">{saving ? "Saving..." : "Save"}</Button>
                <Button onClick={() => setEditing(false)} variant="ghost" className="rounded-full">Cancel</Button>
              </div>
            </div>
          ) : (
            <>
              <h1 className="font-display text-4xl md:text-5xl font-bold tracking-tight mt-2">{user.name}</h1>
              <p className="text-muted-foreground mt-1">{user.email}</p>
              {user.bio && <p className="text-sm mt-3 max-w-xl">{user.bio}</p>}
              <Button onClick={() => { setName(user.name); setBio(user.bio || ""); setEditing(true); }} variant="outline" className="rounded-full gap-2 mt-4 border-border" data-testid="profile-edit"><Pencil size={15} /> Edit Profile</Button>
            </>
          )}
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-10" data-testid="profile-stats">
        <StatCard icon={Play} label="Songs played" value={stats?.total_plays ?? 0} />
        <StatCard icon={Heart} label="Favorites" value={favorites.length} />
        <StatCard icon={ListMusic} label="Playlists" value={playlists.length} />
        <StatCard icon={TrendingUp} label="Top artists" value={stats?.top_artists?.length ?? 0} />
      </div>

      {stats?.top_artists?.length > 0 && (
        <div className="mb-10">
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
        <Rail title="Favorite Songs" testid="profile-favorites">
          {favorites.slice(0, 12).map((s, i) => <AlbumCard key={s.id} song={s} list={favorites} index={i} testid={`profile-fav-${i}`} />)}
        </Rail>
      )}

      {playlists.length > 0 && (
        <Rail title="Your Playlists" testid="profile-playlists">
          {playlists.map((pl) => <PlaylistCard key={pl.id} playlist={pl} testid={`profile-playlist-${pl.id}`} />)}
        </Rail>
      )}

      {recentSongs.length > 0 && (
        <Rail title="Recently Played" testid="profile-recent">
          {recentSongs.map((s, i) => <AlbumCard key={s.id} song={s} list={recentSongs} index={i} testid={`profile-recent-${i}`} />)}
        </Rail>
      )}
    </div>
  );
}
