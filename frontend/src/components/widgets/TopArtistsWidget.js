import { useMemo, useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Heart, ChevronRight } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { useData } from "@/context/DataContext";
import { usePlayer } from "@/context/PlayerContext";

const GLOBAL_CHART_ARTISTS = [
  {
    name: "Bruno Mars",
    genre: "Pop / R&B",
    listeners: "32.4M listeners",
    coverUrl: "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=200&auto=format&fit=crop&q=85",
  },
  {
    name: "The Weeknd",
    genre: "R&B / Pop",
    listeners: "29.8M listeners",
    coverUrl: "https://images.unsplash.com/photo-1508700115892-45ecd05ae2ad?w=200&auto=format&fit=crop&q=85",
  },
  {
    name: "Billie Eilish",
    genre: "Alternative",
    listeners: "28.1M listeners",
    coverUrl: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&auto=format&fit=crop&q=85",
  },
  {
    name: "Taylor Swift",
    genre: "Pop",
    listeners: "27.3M listeners",
    coverUrl: "https://images.unsplash.com/photo-1517841905240-472988babdf9?w=200&auto=format&fit=crop&q=85",
  },
  {
    name: "SZA",
    genre: "R&B",
    listeners: "24.9M listeners",
    coverUrl: "https://images.unsplash.com/photo-1524504388940-b1c1722653e1?w=200&auto=format&fit=crop&q=85",
  },
];

export function TopArtistsWidget({ feed }) {
  const { t } = useLanguage();
  const { history } = useData();
  const { playSong } = usePlayer();
  const navigate = useNavigate();

  // Followed artists sync state
  const [followedArtists, setFollowedArtists] = useState(() => {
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

  // Option 1: Combine User's most-played artists from history + Global Top Chart leaders
  const topArtists = useMemo(() => {
    const historyArtistMap = new Map();

    // 1. Calculate user's personal top-listened artists from play history
    if (history && history.length > 0) {
      for (const h of history) {
        if (!h?.song?.artist) continue;
        const aname = h.song.artist.trim();
        if (!historyArtistMap.has(aname)) {
          historyArtistMap.set(aname, {
            name: aname,
            coverUrl: h.song.coverUrl,
            genre: h.song.genre || "Music",
            sampleSong: h.song,
            playCount: 1,
          });
        } else {
          const item = historyArtistMap.get(aname);
          item.playCount += 1;
          if (!item.coverUrl && h.song.coverUrl) item.coverUrl = h.song.coverUrl;
          if (!item.sampleSong) item.sampleSong = h.song;
        }
      }
    }

    // Sort user's listened artists by play count
    const userSorted = Array.from(historyArtistMap.values()).sort(
      (a, b) => b.playCount - a.playCount
    );

    // 2. Merge: User's top artists first (up to 3), then fill remainder with Global Top Chart icons
    const combined = [];
    const seen = new Set();

    for (const art of userSorted) {
      if (combined.length >= 3) break;
      seen.add(art.name.toLowerCase());
      combined.push({
        ...art,
        listeners: `${(25 + art.playCount * 3.2).toFixed(1)}M listeners`,
      });
    }

    for (const globalArt of GLOBAL_CHART_ARTISTS) {
      if (combined.length >= 5) break;
      if (!seen.has(globalArt.name.toLowerCase())) {
        seen.add(globalArt.name.toLowerCase());
        combined.push(globalArt);
      }
    }

    return combined.slice(0, 5).map((art, idx) => ({
      ...art,
      rank: idx + 1,
    }));
  }, [history]);

  const handleArtistClick = (artist) => {
    navigate(`/artist/${encodeURIComponent(artist.name)}`);
  };

  const handleHeartClick = (e, artist) => {
    e.stopPropagation();
    const artName = artist.name?.trim();
    if (!artName) return;

    setFollowedArtists((prev) => {
      const isCurrently = prev.some((a) => a?.toLowerCase().trim() === artName.toLowerCase());
      const next = isCurrently
        ? prev.filter((a) => a?.toLowerCase().trim() !== artName.toLowerCase())
        : Array.from(new Set([...prev.filter((a) => a?.toLowerCase().trim() !== artName.toLowerCase()), artName]));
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
          onClick={() => navigate("/search")}
          className="text-xs font-medium text-muted-foreground hover:text-foreground flex items-center gap-0.5 transition-colors"
        >
          {t("see_all", "See all")} <ChevronRight size={13} />
        </button>
      </div>

      <div className="space-y-3">
        {topArtists.map((artist) => {
          const isFav = isArtistFollowed(artist.name);
          return (
            <div
              key={artist.name}
              onClick={() => handleArtistClick(artist)}
              className="flex items-center justify-between gap-3 p-1.5 -mx-1.5 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition-all cursor-pointer group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-xs font-mono font-semibold text-muted-foreground w-3.5 text-center shrink-0">
                  {artist.rank}
                </span>
                <img
                  src={artist.coverUrl}
                  alt={artist.name}
                  className="w-10 h-10 rounded-full object-cover shrink-0 shadow-xs border border-border/40 group-hover:scale-105 transition-transform"
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground truncate group-hover:text-primary transition-colors">
                    {artist.name}
                  </p>
                  <p className="text-[11px] text-muted-foreground font-mono truncate">
                    {artist.listeners}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={(e) => handleHeartClick(e, artist)}
                aria-label={`Favorite ${artist.name}`}
                className="p-1.5 text-muted-foreground hover:text-primary transition-colors shrink-0"
              >
                <Heart
                  size={15}
                  className={isFav ? "fill-primary text-primary" : "transition-transform active:scale-75"}
                />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
