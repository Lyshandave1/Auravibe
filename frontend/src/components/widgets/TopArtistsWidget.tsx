import React, { useMemo, useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Star, ChevronRight } from "lucide-react";
import { api } from "@/lib/api";
import { useLanguage } from "@/context/LanguageContext";
import { useData } from "@/context/DataContext";
import { usePlayer } from "@/context/PlayerContext";
import { extractSystemTopArtists, getArtistAvatarFallback } from "@/lib/artists";

export interface TopArtistsWidgetProps {
  feed?: any;
}

export function TopArtistsWidget({ feed }: TopArtistsWidgetProps) {
  const { t } = useLanguage();
  const { history, favorites } = useData();
  const { playSong } = usePlayer();
  const navigate = useNavigate();
  const [backendArtists, setBackendArtists] = useState<any[]>([]);

  useEffect(() => {
    api
      .get("/music/top-artists")
      .then((res) => {
        if (Array.isArray(res.data) && res.data.length > 0) {
          setBackendArtists(res.data);
        }
      })
      .catch(() => {});
  }, []);

  const [followedArtists, setFollowedArtists] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("av_followed_artists") || "[]");
    } catch {
      return [];
    }
  });

  useEffect(() => {
    const handleStorage = () => {
      try {
        setFollowedArtists(JSON.parse(localStorage.getItem("av_followed_artists") || "[]"));
      } catch {}
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  const isArtistFollowed = (name = "") => {
    return followedArtists.some((a) => a?.toLowerCase().trim() === name?.toLowerCase().trim());
  };

  const topArtists = useMemo(() => {
    const all = extractSystemTopArtists(backendArtists, history, favorites, feed);
    return all.slice(0, 5);
  }, [backendArtists, history, favorites, feed]);

  const handleArtistClick = (artist: any) => {
    navigate(`/artist/${encodeURIComponent(artist.name)}`);
  };

  const handleStarClick = (e: React.MouseEvent, artist: any) => {
    e.stopPropagation();
    const artName = artist.name?.trim();
    if (!artName) return;

    setFollowedArtists((prev) => {
      const isCurrently = prev.some((a) => a?.toLowerCase().trim() === artName.toLowerCase());
      const next = isCurrently
        ? prev.filter((a) => a?.toLowerCase().trim() !== artName.toLowerCase())
        : Array.from(
            new Set([
              ...prev.filter((a) => a?.toLowerCase().trim() !== artName.toLowerCase()),
              artName,
            ])
          );
      try {
        localStorage.setItem("av_followed_artists", JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  if (!topArtists || topArtists.length === 0) {
    return null;
  }

  return (
    <div className="bg-card/40 dark:bg-card/60 backdrop-blur-xl border border-border/70 rounded-2xl p-5 shadow-sm">
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-display text-base font-bold tracking-tight text-foreground">
          {t("top_artists", "Top Artists")}
        </h3>
        <button
          onClick={() => navigate("/section/top-artists")}
          className="text-xs font-medium text-muted-foreground hover:text-foreground flex items-center gap-0.5 transition-colors cursor-pointer"
        >
          {t("see_all", "See all")} <ChevronRight size={13} />
        </button>
      </div>

      <div className="space-y-3">
        {topArtists.map((artist: any, idx: number) => {
          const isFav = isArtistFollowed(artist.name);
          return (
            <div
              key={artist.name}
              onClick={() => handleArtistClick(artist)}
              className="flex items-center justify-between gap-3 p-1.5 -mx-1.5 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition-all cursor-pointer group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-xs font-mono font-semibold text-muted-foreground w-3.5 text-center shrink-0">
                  {artist.rank || idx + 1}
                </span>
                <img
                  src={artist.coverUrl || getArtistAvatarFallback(artist.name)}
                  alt={artist.name}
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = getArtistAvatarFallback(artist.name);
                  }}
                  className="w-10 h-10 rounded-full object-cover shrink-0 shadow-xs border border-border/40 group-hover:scale-105 transition-transform"
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground truncate group-hover:text-primary transition-colors">
                    {artist.name}
                  </p>
                  <p className="text-[11px] text-muted-foreground font-mono truncate">
                    {artist.listeners || `${Math.max(12, 85 - idx * 7).toFixed(1)}M listeners`}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={(e) => handleStarClick(e, artist)}
                aria-label={`Favorite ${artist.name}`}
                className="p-1.5 text-muted-foreground hover:text-primary transition-colors shrink-0 cursor-pointer"
              >
                <Star
                  size={15}
                  className={
                    isFav ? "fill-primary text-primary" : "transition-transform active:scale-75"
                  }
                />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default TopArtistsWidget;
