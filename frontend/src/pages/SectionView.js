import { useEffect, useState, useMemo } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { api, resolveUrl } from "@/lib/api";
import { usePlayer } from "@/context/PlayerContext";
import { useLanguage } from "@/context/LanguageContext";
import { useData } from "@/context/DataContext";
import { SongList } from "@/components/SongList";
import { Button } from "@/components/ui/button";
import { Play, Pause, Shuffle, ChevronLeft, Loader2, Sparkles, Flame, Star, Radio, Users } from "lucide-react";
import { extractSystemTopArtists } from "@/lib/artists";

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
  "top-artists": {
    title: "Top Artists",
    subtitle: "Chart leaders, trending hitmakers, and your most played artists",
    icon: Users,
    isArtistsView: true,
  },
};

const sectionMemoryCache = new Map();

export default function SectionView() {
  const { type } = useParams();
  const [searchParams] = useSearchParams();
  const filterQuery = (searchParams.get("filter") || "").toLowerCase().trim();
  const navigate = useNavigate();
  const { playCollection, currentSong, isPlaying, togglePlay } = usePlayer();
  const { history, favorites } = useData();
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
  const [feedData, setFeedData] = useState(null);
  const [backendArtists, setBackendArtists] = useState(() => sectionMemoryCache.get("backend-top-artists") || []);

  useEffect(() => {
    let mounted = true;
    const existing = sectionMemoryCache.get(type);
    if (existing && existing.length > 0) {
      setSongs(existing);
      setLoading(false);
    } else {
      setLoading(true);
    }

    // Main fetch promises from system backend
    const fetchPromises = [api.get("/music/feed")];
    if (config.isArtistsView) {
      fetchPromises.push(
        api.get("/music/top-artists").catch(() => ({ data: [] }))
      );
    }

    Promise.all(fetchPromises)
      .then(async (results) => {
        if (!mounted) return;
        const feedRes = results[0];
        const feed = feedRes.data || {};
        setFeedData(feed);

        let list = [];
        if (config.feedKey && feed[config.feedKey]?.length > 0) {
          list = feed[config.feedKey];
        }

        if (config.isArtistsView && results[1]?.data) {
          const loadedArtists = results[1].data;
          sectionMemoryCache.set("backend-top-artists", loadedArtists);
          setBackendArtists(loadedArtists);
        } else if (list.length < 20 && !config.isArtistsView) {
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
          if (!config.isArtistsView) {
            const searchRes = await api.get("/music/search", { params: { q: config.query, limit: 50 } });
            if (mounted && searchRes.data?.songs) {
              sectionMemoryCache.set(type, searchRes.data.songs);
              setSongs(searchRes.data.songs);
            }
          }
        } catch {}
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [type, config.feedKey, config.query, config.isArtistsView]);

  // Combine user's top history artists + system feed artists + backend top artists
  const topArtistsList = useMemo(() => {
    if (!config.isArtistsView) return [];
    return extractSystemTopArtists(backendArtists, history, favorites, feedData);
  }, [config.isArtistsView, backendArtists, history, favorites, feedData]);

  // Filtered artists for instant search in Top Artists view
  const filteredArtists = useMemo(() => {
    if (!filterQuery) return topArtistsList;
    return topArtistsList.filter((a) => {
      const matchName = a.name?.toLowerCase().includes(filterQuery);
      const matchGenre = a.genre?.toLowerCase().includes(filterQuery);
      return matchName || matchGenre;
    });
  }, [topArtistsList, filterQuery]);

  // Compute filtered songs if filter is active for song views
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
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <button
                onClick={() => navigate(-1)}
                className="w-8 h-8 rounded-full bg-card/60 hover:bg-card border border-border/60 flex items-center justify-center text-foreground hover:scale-105 active:scale-95 transition-all cursor-pointer shadow-xs shrink-0"
                aria-label="Back"
                title="Go back"
              >
                <ChevronLeft size={18} />
              </button>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                {config.title}
              </h1>
            </div>
            <p className="text-xs md:text-sm text-muted-foreground ml-10 sm:ml-11">
              {config.subtitle} • <span className="font-mono">
                {config.isArtistsView
                  ? `${filteredArtists.length} ${filteredArtists.length === 1 ? "artist" : "artists"}`
                  : `${filteredSongs.length} ${filteredSongs.length === 1 ? "song" : "songs"}`}
              </span>
            </p>
          </div>

          {/* Action buttons (Play & Shuffle) for song sections only */}
          {!config.isArtistsView && (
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
          )}
        </div>
      </div>

      {/* Top Artists Grid View */}
      {config.isArtistsView ? (
        loading && topArtistsList.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-28 gap-3">
            <Loader2 className="animate-spin text-primary" size={32} />
            <p className="text-xs text-muted-foreground font-mono">Loading top artists...</p>
          </div>
        ) : filteredArtists.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <Users size={40} className="text-muted-foreground mb-3 opacity-50" />
            <p className="text-muted-foreground text-sm">No artists match your search filter</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6 pt-2">
            {filteredArtists.map((artist, idx) => (
              <div
                key={artist.name}
                onClick={() => navigate(`/artist/${encodeURIComponent(artist.name)}`)}
                className="group flex flex-col items-center text-center cursor-pointer p-3.5 rounded-2xl bg-card/40 hover:bg-card/80 border border-border/50 hover:border-border transition-all duration-300 hover:scale-105 hover:shadow-lg select-none"
              >
                <div className="relative aspect-square w-full rounded-full overflow-hidden bg-elevated shadow-md mb-3">
                  <img
                    src={resolveUrl(artist.coverUrl) || "https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?w=400&q=80"}
                    alt={artist.name}
                    loading="lazy"
                    draggable={false}
                    onError={(e) => { e.currentTarget.src = "https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?w=400&q=80"; }}
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110 pointer-events-none"
                  />
                  <div className="absolute top-2 left-2 w-6 h-6 rounded-full bg-black/75 backdrop-blur-md flex items-center justify-center text-[11px] font-mono font-bold text-white border border-white/10 shadow-xs">
                    {artist.rank || idx + 1}
                  </div>
                </div>
                <h3 className="font-semibold text-sm text-foreground truncate w-full group-hover:text-primary transition-colors">
                  {artist.name}
                </h3>
                <p className="text-xs text-muted-foreground truncate w-full mt-0.5 font-medium">
                  {artist.listeners || artist.genre || "Artist"}
                </p>
              </div>
            ))}
          </div>
        )
      ) : (
        /* Regular Song Sections (Popular, Recommended, Fresh Finds, etc.) */
        loading && songs.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-28 gap-3">
            <Loader2 className="animate-spin text-primary" size={32} />
            <p className="text-xs text-muted-foreground font-mono">Loading chart songs...</p>
          </div>
        ) : (
          <div className="pt-1">
            <SongList
              songs={filteredSongs}
              numbered
              emptyText="No songs match your search filter"
              testid="section-songs-list"
            />
          </div>
        )
      )}
    </div>
  );
}
