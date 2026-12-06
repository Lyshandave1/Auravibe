import React, { useEffect, useState, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { api, resolveUrl } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { useUI } from "@/context/UIContext";
import { useLanguage } from "@/context/LanguageContext";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Rail } from "@/components/Rail";
import { AlbumCard } from "@/components/cards/AlbumCard";
import { PlaylistCard } from "@/components/cards/PlaylistCard";
import {
  Star,
  ListMusic,
  Play,
  TrendingUp,
  Loader2,
  MapPin,
  Calendar,
  Camera,
  ChevronRight,
  Clock,
  Settings,
  RefreshCw,
  LogOut,
  Crown,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { Song } from "@/types";

interface StatsData {
  total_plays?: number;
  top_artists?: Array<{ name?: string; artist?: string; count?: number; plays?: number }>;
  top_songs?: any[];
}

export default function Profile() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { user, setUser, logout, switchAccount } = useAuth();
  const { openPremium } = useUI();
  const { favorites, playlists, history } = useData();

  const localStats = useMemo<StatsData>(() => {
    if (!history || history.length === 0) {
      return { total_plays: 0, top_artists: [], top_songs: [] };
    }
    const artistCounts: Record<string, number> = {};
    for (const h of history) {
      const art = h?.song?.artist?.trim();
      if (art) {
        artistCounts[art] = (artistCounts[art] || 0) + 1;
      }
    }
    const top_artists = Object.entries(artistCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([artist, count]) => ({
        name: artist,
        artist,
        count,
        plays: count,
      }));

    return {
      total_plays: history.length,
      top_artists,
      top_songs: [],
    };
  }, [history]);

  const profileUserId = user?.userId || user?.user_id || user?.id || "";
  const profileStatsKey = profileUserId ? `av_u_${profileUserId}_profile_stats` : null;

  const [stats, setStats] = useState<StatsData | null>(() => {
    if (!profileStatsKey) return null;
    try {
      const cached = localStorage.getItem(profileStatsKey) || localStorage.getItem("av_profile_stats_cache");
      return cached ? JSON.parse(cached) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (!profileStatsKey) {
      setStats(null);
    } else {
      try {
        const cached = localStorage.getItem(profileStatsKey);
        if (cached) setStats(JSON.parse(cached));
      } catch {}
    }
  }, [profileStatsKey]);

  const displayStats = useMemo<StatsData>(() => {
    if (stats?.top_artists && stats.top_artists.length > 0) {
      return stats;
    }
    if (localStats.top_artists && localStats.top_artists.length > 0) {
      return localStats;
    }
    return stats || localStats;
  }, [stats, localStats]);

  const [viewAvatarOpen, setViewAvatarOpen] = useState(false);
  const [uploadingPic, setUploadingPic] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const getFallbackLocation = (): string => {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
      if (tz.includes("Manila") || tz.includes("Philippines")) return "Philippines";
      if (tz.includes("Tokyo") || tz.includes("Japan")) return "Japan";
      if (tz.includes("Singapore")) return "Singapore";
      if (tz.includes("Seoul") || tz.includes("Korea")) return "South Korea";
      if (
        tz.includes("New_York") ||
        tz.includes("Los_Angeles") ||
        tz.includes("Chicago") ||
        tz.includes("America")
      )
        return "United States";
      if (tz.includes("London") || tz.includes("Europe")) return "United Kingdom";
      if (tz.includes("Sydney") || tz.includes("Australia")) return "Australia";
      const parts = tz.split("/");
      if (parts.length > 1) return parts[parts.length - 1].replace(/_/g, " ");
    } catch {}
    return "Philippines";
  };

  const [userCountry, setUserCountry] = useState<string>(() => {
    return localStorage.getItem("av_user_country") || getFallbackLocation();
  });

  useEffect(() => {
    api
      .get("/geo/location")
      .then((res) => {
        const country = res.data?.country;
        if (country && country !== "Unknown") {
          setUserCountry(country);
          try {
            localStorage.setItem("av_user_country", country);
          } catch {}
        }
      })
      .catch(() => {
        fetch("https://ipwho.is/")
          .then((r) => r.json())
          .then((d) => {
            if (d?.country) {
              setUserCountry(d.country);
              try {
                localStorage.setItem("av_user_country", d.country);
              } catch {}
            }
          })
          .catch(() => {});
      });
  }, []);

  const detectedLocation = userCountry || getFallbackLocation();

  const joinedDate = useMemo(() => {
    if (!user?.created_at)
      return new Date().toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
      });
    try {
      const d = new Date(user.created_at);
      if (isNaN(d.getTime()))
        return new Date().toLocaleDateString("en-US", {
          month: "long",
          year: "numeric",
        });
      return d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    } catch {
      return new Date().toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
      });
    }
  }, [user?.created_at]);

  useEffect(() => {
    api
      .get("/stats")
      .then((r) => {
        if (r.data) {
          setStats(r.data);
          if (profileStatsKey) {
            try {
              localStorage.setItem(profileStatsKey, JSON.stringify(r.data));
            } catch {}
          }
        }
      })
      .catch(() => {});
  }, [history.length, favorites.length, playlists.length, profileStatsKey]);

  const recentSongs = useMemo(() => {
    const seen = new Set<string>();
    const out: Song[] = [];
    for (const h of history) {
      if (h?.song?.id && !seen.has(h.song.id)) {
        seen.add(h.song.id);
        out.push(h.song);
      }
      if (out.length >= 10) break;
    }
    return out;
  }, [history]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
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
  const rawAvatar = user.picture ? resolveUrl(user.picture) : undefined;
  const avatarUrl =
    rawAvatar && rawAvatar.includes("googleusercontent.com")
      ? rawAvatar.replace(/=s\d+(-c)?.*$/, "=s512-c")
      : rawAvatar;

  const StatCard = ({
    icon: Icon,
    label,
    value,
  }: {
    icon: React.ComponentType<{ size?: number; className?: string }>;
    label: string;
    value: number | string;
  }) => (
    <div className="bg-card border border-border rounded-xl p-4 flex items-center gap-3">
      <div className="w-10 h-10 rounded-lg bg-primary/15 flex items-center justify-center">
        <Icon size={18} className="text-primary" />
      </div>
      <div>
        <p className="font-display text-xl font-bold">{value}</p>
        <p className="text-xs text-muted-foreground">{label}</p>
      </div>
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

      <div className="flex flex-row gap-4 sm:gap-6 md:gap-8 items-start mb-6 sm:mb-10 pt-2 sm:pt-4 text-left">
        <div className="relative shrink-0">
          <Avatar
            onClick={() => setViewAvatarOpen(true)}
            className="w-20 h-20 sm:w-28 sm:h-28 md:w-36 md:h-36 border border-border/80 shadow-md cursor-pointer hover:opacity-90 transition-opacity"
            title="Click to view photo"
          >
            <AvatarImage src={avatarUrl} alt={user.name} />
            <AvatarFallback className="bg-primary text-primary-foreground text-xl sm:text-3xl md:text-4xl font-bold">
              {initials}
            </AvatarFallback>
          </Avatar>

          <button
            onClick={(e) => {
              e.stopPropagation();
              fileInputRef.current?.click();
            }}
            disabled={uploadingPic}
            className="absolute bottom-0 right-0 p-1.5 sm:p-2 md:p-2.5 rounded-full bg-primary hover:bg-primary/90 text-white shadow-lg border-2 border-background cursor-pointer hover:scale-110 active:scale-95 transition-all"
            title="Change photo"
          >
            {uploadingPic ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <Camera size={12} className="sm:w-3.5 sm:h-3.5" />
            )}
          </button>
        </div>

        <div className="flex-1 min-w-0 pt-0.5 sm:pt-1 md:pt-2 w-full flex flex-col items-start text-left">
          <div className="space-y-1.5 sm:space-y-2 w-full flex flex-col items-start">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-display text-xl sm:text-3xl md:text-5xl font-bold tracking-tight">
                  {user.name}
                </h1>
                {(user.isPro || user.plan === "premium") && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-black tracking-wide bg-primary text-primary-foreground shadow-xs shadow-primary/20">
                    <Crown size={12} className="fill-current text-primary-foreground" /> PRO
                  </span>
                )}
              </div>
              <p className="text-muted-foreground text-[11px] sm:text-sm mt-0.5">{user.email}</p>
            </div>

            {user.bio && (
              <p className="text-xs sm:text-sm text-foreground/90 max-w-xl font-normal leading-relaxed">
                {user.bio}
              </p>
            )}

            <div className="flex flex-row items-center gap-2 text-[10.5px] sm:text-xs text-muted-foreground pt-0.5 whitespace-nowrap overflow-hidden">
              <div className="flex items-center gap-1 shrink-0">
                <MapPin size={11} className="text-primary shrink-0" />
                <span className="truncate max-w-[130px] sm:max-w-[200px] text-foreground/80">
                  {detectedLocation}
                </span>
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

      <div
        className="hidden md:grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4 mb-8"
        data-testid="profile-stats"
      >
        <StatCard icon={Play} label="Songs played" value={displayStats?.total_plays ?? localStats.total_plays} />
        <StatCard icon={Star} label="Favorites" value={favorites.length} />
        <StatCard icon={ListMusic} label="Playlists" value={playlists.length} />
        <StatCard icon={TrendingUp} label="Top artists" value={displayStats?.top_artists?.length ?? localStats.top_artists.length} />
      </div>

      {displayStats?.top_artists && displayStats.top_artists.length > 0 && (
        <div className="mb-8 sm:mb-10 animate-fade-in">
          <h2 className="font-display text-lg sm:text-xl font-bold mb-3 sm:mb-4">Your Top Artists</h2>
          <div className="flex flex-wrap gap-2 sm:gap-2.5">
            {displayStats.top_artists.map((a, i) => {
              const artistName = a.name || a.artist || "";
              const playCount = a.count ?? a.plays ?? 0;
              if (!artistName) return null;
              return (
                <button
                  key={artistName + i}
                  type="button"
                  onClick={() => navigate(`/artist/${encodeURIComponent(artistName)}`)}
                  className="bg-accent/70 hover:bg-accent border border-border/40 hover:border-primary/40 rounded-full px-4 py-2 text-sm font-medium flex items-center gap-2 transition-all hover:-translate-y-[1px] active:scale-95 cursor-pointer shadow-none group"
                  title={`View ${artistName}'s profile`}
                >
                  <span className="text-primary font-bold">#{i + 1}</span>
                  <span className="text-foreground group-hover:text-primary transition-colors">
                    {artistName}
                  </span>
                  <span className="text-muted-foreground text-xs font-normal">
                    ({playCount} {playCount === 1 ? "play" : "plays"})
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="md:hidden mb-10" data-testid="profile-account-actions">
        <h2 className="font-display text-lg md:text-xl font-bold mb-3 flex items-center gap-2">
          {t("account_actions", "Account & Settings")}
        </h2>
        <div className="bg-card/70 dark:bg-card/40 border border-border/70 rounded-2xl overflow-hidden backdrop-blur-md shadow-sm divide-y divide-border/50">
          <button
            onClick={() => navigate("/settings", { state: { from: "/profile" } })}
            data-testid="profile-action-settings"
            className="w-full flex items-center justify-between px-4 py-3.5 hover:bg-accent/60 active:bg-accent transition-colors text-left group cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center text-primary group-hover:scale-105 transition-transform">
                <Settings size={18} />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">Settings</p>
                <p className="text-xs text-muted-foreground">
                  Theme, audio quality, and preferences
                </p>
              </div>
            </div>
            <ChevronRight
              size={18}
              className="text-muted-foreground/60 group-hover:text-foreground group-hover:translate-x-0.5 transition-all shrink-0"
            />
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
            <ChevronRight
              size={18}
              className="text-muted-foreground/60 group-hover:text-foreground group-hover:translate-x-0.5 transition-all shrink-0"
            />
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
            <ChevronRight
              size={18}
              className="text-destructive/60 group-hover:text-destructive group-hover:translate-x-0.5 transition-all shrink-0"
            />
          </button>
        </div>
      </div>

      {favorites.length > 0 && (
        <div className="hidden md:block">
          <Rail
            title="Favorite Songs"
            seeAllHref="/library?tab=favorites"
            testid="profile-favorites"
          >
            {favorites.slice(0, 10).map((s, i) => (
              <AlbumCard
                key={s.id}
                song={s}
                list={favorites}
                index={i}
                testid={`profile-fav-${i}`}
              />
            ))}
          </Rail>
        </div>
      )}

      {playlists.length > 0 && (
        <div className="hidden md:block">
          <Rail
            title="Your Playlists"
            seeAllHref="/library?tab=playlists"
            testid="profile-playlists"
          >
            {playlists.map((pl) => (
              <PlaylistCard key={pl.id} playlist={pl} testid={`profile-playlist-${pl.id}`} />
            ))}
          </Rail>
        </div>
      )}

      {recentSongs.length > 0 && (
        <div className="hidden md:block">
          <Rail title="Recently Played" seeAllHref="/library?tab=recent" testid="profile-recent">
            {recentSongs.slice(0, 10).map((s, i) => (
              <AlbumCard
                key={s.id}
                song={s}
                list={recentSongs}
                index={i}
                testid={`profile-recent-${i}`}
              />
            ))}
          </Rail>
        </div>
      )}

      {/* View Avatar Modal */}
      <Dialog open={viewAvatarOpen} onOpenChange={setViewAvatarOpen}>
        <DialogContent className="bg-card border-none shadow-2xl sm:max-w-md p-6 sm:p-7 flex flex-col items-center">
          <DialogHeader className="w-full text-center">
            <DialogTitle className="font-display text-xl text-center">{user.name}</DialogTitle>
          </DialogHeader>
          <div className="relative my-4 w-72 h-72 sm:w-80 sm:h-80 rounded-full overflow-hidden shadow-xl flex items-center justify-center">
            {avatarUrl ? (
              <img src={avatarUrl} alt={user.name} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full bg-primary flex items-center justify-center text-7xl font-bold text-white">
                {initials}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
