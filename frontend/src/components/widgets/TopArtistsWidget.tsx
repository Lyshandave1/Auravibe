import React, { useMemo, useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Star, ChevronRight, User } from "lucide-react";
import { getWithRetry } from "@/lib/api";
import { useLanguage } from "@/context/LanguageContext";
import { useData } from "@/context/DataContext";
import {
  extractSystemTopArtists,
  getOfficialArtistPortrait,
  formatMonthlyListeners,
  prefetchArtistProfile,
  seedManyArtistPreviews,
} from "@/lib/artists";

export interface TopArtistsWidgetProps {
  feed?: any;
}

export function TopArtistsWidget({ feed }: TopArtistsWidgetProps) {
  const { t } = useLanguage();
  const { history, favorites, isFollowingArtist, toggleFollowArtist } = useData();
  const navigate = useNavigate();
  const [backendArtists, setBackendArtists] = useState<any[]>(() => {
    try {
      const cached = sessionStorage.getItem("av_top_artists_v2");
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return [];
  });
  const [loading, setLoading] = useState(() => backendArtists.length === 0);

  useEffect(() => {
    let alive = true;
    getWithRetry("/music/top-artists")
      .then((res) => {
        if (alive && res && Array.isArray(res.data) && res.data.length > 0) {
          setBackendArtists(res.data);
          try {
            sessionStorage.setItem("av_top_artists_v2", JSON.stringify(res.data));
          } catch {}
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const topArtists = useMemo(() => {
    const all = extractSystemTopArtists(backendArtists, history, favorites, feed);
    return all.slice(0, 7);
  }, [backendArtists, history, favorites, feed]);

  useEffect(() => {
    if (topArtists.length > 0) {
      seedManyArtistPreviews(topArtists);
    }
  }, [topArtists]);

  const handleArtistClick = (artist: any) => {
    prefetchArtistProfile(artist.name, artist);
    navigate(`/artist/${encodeURIComponent(artist.name)}`);
  };

  const handleStarClick = async (e: React.MouseEvent, artist: any) => {
    e.stopPropagation();
    const artName = artist.name?.trim();
    if (!artName) return;
    await toggleFollowArtist(artName, artist.image || artist.coverUrl || "");
  };

  if (!topArtists || topArtists.length === 0) {
    if (!loading) return null;
    return (
      <div className="bg-card/40 dark:bg-card/60 backdrop-blur-xl border border-border/70 rounded-2xl p-5 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <div className="h-4 w-24 rounded bg-muted/50 animate-pulse" />
          <div className="h-3 w-12 rounded bg-muted/40 animate-pulse" />
        </div>
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 p-1.5">
              <div className="w-10 h-10 rounded-full bg-muted/50 animate-pulse shrink-0" />
              <div className="flex-1 space-y-1.5">
                <div className="h-3.5 w-2/3 rounded bg-muted/50 animate-pulse" />
                <div className="h-2.5 w-1/3 rounded bg-muted/40 animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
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
          const isFav = isFollowingArtist(artist.name);
          return (
            <div
              key={artist.name}
              onMouseEnter={() => prefetchArtistProfile(artist.name, artist)}
              onTouchStart={() => prefetchArtistProfile(artist.name, artist)}
              onClick={() => handleArtistClick(artist)}
              className="flex items-center justify-between gap-3 p-1.5 -mx-1.5 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition-all cursor-pointer group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-xs font-semibold tabular-nums text-foreground/75 w-4 text-center shrink-0">
                  {artist.rank || idx + 1}
                </span>
                <div className="w-10 h-10 rounded-full overflow-hidden shrink-0 shadow-xs border border-border/40 bg-elevated flex items-center justify-center group-hover:scale-105 transition-transform">
                  {getOfficialArtistPortrait(artist.name) || artist.coverUrl ? (
                    <img
                      src={getOfficialArtistPortrait(artist.name) || artist.coverUrl}
                      alt={artist.name}
                      decoding="async"
                      onError={(e) => {
                        (e.currentTarget as HTMLElement).style.display = "none";
                      }}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <User size={18} className="text-muted-foreground/50" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground truncate group-hover:text-primary transition-colors">
                    {artist.name}
                  </p>
                  <p className="text-xs font-medium text-muted-foreground tabular-nums truncate">
                    {artist.listeners ||
                      formatMonthlyListeners(artist.monthlyListeners) ||
                      artist.genre ||
                      "Artist"}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={(e) => handleStarClick(e, artist)}
                aria-label={`Favorite ${artist.name}`}
                className="p-1.5 text-muted-foreground hover:text-primary transition-transform hover:scale-110 active:scale-90 shrink-0 cursor-pointer"
              >
                <Star
                  size={19}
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
