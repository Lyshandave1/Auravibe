import { useEffect, useState, useMemo } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "@/lib/api";
import { usePlayer } from "@/context/PlayerContext";
import { useLanguage } from "@/context/LanguageContext";
import { SongList } from "@/components/SongList";
import { Button } from "@/components/ui/button";
import { Play, Pause, Shuffle, ChevronLeft, Loader2, Sparkles, Flame, Star, Radio } from "lucide-react";

const SECTION_CONFIGS = {
  popular: {
    title: "Popular Right Now",
    subtitle: "The most played and trending hits across all genres",
    icon: Flame,
    query: "top hits 2024 pop",
    feedKey: "popular",
  },
  recommended: {
    title: "Recommended",
    subtitle: "Curated selections based on your music taste",
    icon: Sparkles,
    query: "recommended acoustic r&b pop",
    feedKey: "recommended",
  },
  new: {
    title: "Best New Songs",
    subtitle: "Discover brand new music and latest releases",
    icon: Star,
    query: "new releases latest music",
    feedKey: "new_releases",
  },
};

const sectionMemoryCache = new Map();

export default function SectionView() {
  const { type } = useParams();
  const [searchParams] = useSearchParams();
  const filterQuery = (searchParams.get("filter") || "").toLowerCase().trim();
  const navigate = useNavigate();
  const { playCollection, currentSong, isPlaying, togglePlay } = usePlayer();
  const { t } = useLanguage();

  const config = SECTION_CONFIGS[type] || {
    title: type ? type.charAt(0).toUpperCase() + type.slice(1).replace("-", " ") : "Collection",
    subtitle: "Explore popular music tracks",
    icon: Radio,
    query: type || "music",
  };

  const cached = sectionMemoryCache.get(type);
  const [songs, setSongs] = useState(cached || []);
  const [loading, setLoading] = useState(!cached);

  useEffect(() => {
    let mounted = true;
    const existing = sectionMemoryCache.get(type);
    if (existing && existing.length > 0) {
      setSongs(existing);
      setLoading(false);
      return;
    }

    setLoading(true);
    // First try to fetch from feed or search query
    api.get("/music/feed")
      .then(async (res) => {
        if (!mounted) return;
        let list = [];
        if (config.feedKey && res.data?.[config.feedKey]?.length > 0) {
          list = res.data[config.feedKey];
        }

        // If list is small or not available, fetch 50 songs from search
        if (list.length < 20) {
          try {
            const searchRes = await api.get("/music/search", { params: { q: config.query, limit: 50 } });
            if (searchRes.data?.songs?.length > 0) {
              list = searchRes.data.songs;
            }
          } catch {}
        }

        if (mounted) {
          sectionMemoryCache.set(type, list);
          setSongs(list);
        }
      })
      .catch(async () => {
        if (!mounted) return;
        try {
          const searchRes = await api.get("/music/search", { params: { q: config.query, limit: 50 } });
          if (mounted && searchRes.data?.songs) {
            sectionMemoryCache.set(type, searchRes.data.songs);
            setSongs(searchRes.data.songs);
          }
        } catch {}
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [type, config.feedKey, config.query]);

  // Compute filtered songs if filter is active
  const filteredSongs = useMemo(() => {
    if (!filterQuery) return songs;
    return songs.filter((s) => {
      const matchTitle = s.title?.toLowerCase().includes(filterQuery);
      const matchArtist = s.artist?.toLowerCase().includes(filterQuery);
      const matchAlbum = s.album?.toLowerCase().includes(filterQuery);
      return matchTitle || matchArtist || matchAlbum;
    });
  }, [songs, filterQuery]);

  const isCurrentSectionPlaying = useMemo(() => {
    return isPlaying && filteredSongs.some((s) => s.id === currentSong?.id);
  }, [isPlaying, filteredSongs, currentSong]);

  const handlePlayAll = (doShuffle = false) => {
    if (filteredSongs.length === 0) return;
    if (isCurrentSectionPlaying && !doShuffle) {
      togglePlay();
      return;
    }
    playCollection(filteredSongs, 0, doShuffle);
  };

  const Icon = config.icon;

  return (
    <div className="w-full pb-16 animate-fade-in space-y-6">
      {/* Header section with Apple Music style */}
      <div className="flex flex-col gap-3 border-b border-border/40 pb-5 pt-1">
        <button
          onClick={() => navigate(-1)}
          className="w-8 h-8 rounded-full bg-card/60 hover:bg-card border border-border/60 flex items-center justify-center text-foreground hover:scale-105 transition-all cursor-pointer shadow-xs w-fit"
          aria-label="Back"
        >
          <ChevronLeft size={18} />
        </button>

        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
              {config.title}
            </h1>
            <p className="text-xs md:text-sm text-muted-foreground">
              {config.subtitle} • <span className="font-mono">{filteredSongs.length} {filteredSongs.length === 1 ? "song" : "songs"}</span>
            </p>
          </div>

          {/* Action buttons (Play & Shuffle) */}
          <div className="flex items-center gap-2.5 shrink-0">
            <Button
              onClick={() => handlePlayAll(false)}
              className="rounded-full gap-2 px-5 h-9 bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-semibold shadow-xs hover:scale-105 transition-all cursor-pointer"
            >
              {isCurrentSectionPlaying ? (
                <>
                  <Pause size={15} className="fill-current" /> Pause
                </>
              ) : (
                <>
                  <Play size={15} className="fill-current ml-0.5" /> Play All
                </>
              )}
            </Button>
            <Button
              onClick={() => handlePlayAll(true)}
              variant="outline"
              className="rounded-full gap-2 px-4 h-9 border-border/80 hover:bg-card text-foreground text-xs font-medium hover:scale-105 transition-all cursor-pointer"
            >
              <Shuffle size={14} /> Shuffle
            </Button>
          </div>
        </div>
      </div>

      {/* Song List Table */}
      {loading && songs.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-28 gap-3">
          <Loader2 className="animate-spin text-primary" size={32} />
          <p className="text-xs text-muted-foreground font-mono">Loading chart songs...</p>
        </div>
      ) : (
        <div className="pt-2">
          <SongList
            songs={filteredSongs}
            numbered
            emptyText="No songs match your search filter"
            testid="section-songs-list"
          />
        </div>
      )}
    </div>
  );
}
