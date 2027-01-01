import React, { useEffect, useState, useMemo, useRef } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { api, resolveUrl, getActiveRegionCode, setActiveRegionCode } from "@/lib/api";
import { usePlayer } from "@/context/PlayerContext";
import { useLanguage } from "@/context/LanguageContext";
import { useData } from "@/context/DataContext";
import { SongList } from "@/components/SongList";
import { MixCard } from "@/components/cards/MixCard";
import { Button } from "@/components/ui/button";
import {
  Play,
  Pause,
  Shuffle,
  ChevronLeft,
  Loader2,
  Sparkles,
  Flame,
  Star,
  Radio,
  Users,
  User,
  Disc3,
} from "lucide-react";
import {
  extractSystemTopArtists,
  ArtistEntry,
  getOfficialArtistPortrait,
  prefetchArtistProfile,
  seedManyArtistPreviews,
} from "@/lib/artists";
import { prewarmDesktopTracks } from "@/lib/prewarm";
import { Song, FeedData, Artist, HomeFeedMix } from "@/types";

interface SectionConfig {
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  query?: string;
  feedKey?: keyof FeedData;
  isArtistsView?: boolean;
  isMixesOverview?: boolean;
}

const SECTION_CONFIGS: Record<string, SectionConfig> = {
  popular: {
    title: "Popular Right Now",
    subtitle: "The most played and trending hits across all genres",
    icon: Flame,
    query: "top hits",
    feedKey: "popular",
  },
  recommended: {
    title: "Recommended",
    subtitle: "Curated selections based on your music taste",
    icon: Sparkles,
    query: "recommended pop r&b",
    feedKey: "recommended",
  },
  new: {
    title: "Best New Songs",
    subtitle: "Discover brand new music and latest releases",
    icon: Star,
    query: "new releases latest hits",
    feedKey: "new_releases",
  },
  "made-for-you": {
    title: "Made For You",
    subtitle: "Genre-verified mixes crafted for every mood",
    icon: Disc3,
    isMixesOverview: true,
  },
  "top-artists": {
    title: "Top Artists",
    subtitle: "Chart leaders, trending hitmakers, and your most played artists",
    icon: Users,
    isArtistsView: true,
  },
  "most-played": {
    title: "Most Played",
    subtitle: "Your heavy rotation on repeat",
    icon: Flame,
    query: "top hits",
    feedKey: "popular",
  },
};

const loadStoredFeedFallback = (): FeedData | null => {
  try {
    const cc = getActiveRegionCode();
    const raw =
      localStorage.getItem(`av_home_feed_v18_${cc}`) ||
      localStorage.getItem(`av_home_feed_v17_${cc}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.popular ? parsed : null;
  } catch {
    return null;
  }
};

const sectionMemoryCache = new Map<string, any>();

export default function SectionView() {
  const { type: rawType } = useParams<{ type: string }>();
  const type = (rawType || "").toLowerCase().replace(/_/g, "-");
  const [searchParams] = useSearchParams();
  const filterQuery = (searchParams.get("filter") || "").toLowerCase().trim();
  const navigate = useNavigate();
  const { playCollection, currentSong, isPlaying, togglePlay } = usePlayer();
  const { history, favorites } = useData();
  const { t } = useLanguage();
  const currentSectionRef = useRef<string | null>(null);

  const computedMostPlayed = useMemo(() => {
    if (type !== "most-played") return null;
    if (history && history.length > 0) {
      const countMap = new Map<string, number>();
      const songMap = new Map<string, Song>();
      for (const h of history) {
        if (h?.song?.id) {
          countMap.set(h.song.id, (countMap.get(h.song.id) || 0) + 1);
          if (!songMap.has(h.song.id)) songMap.set(h.song.id, h.song);
        }
      }
      const sorted = Array.from(songMap.values()).sort(
        (a, b) => (countMap.get(b.id) || 0) - (countMap.get(a.id) || 0)
      );
      if (sorted.length > 0) return sorted;
    }
    return null;
  }, [type, history]);

  const storedFeed = useMemo(() => loadStoredFeedFallback(), []);
  const [feedData, setFeedData] = useState<FeedData | null>(storedFeed);

  const matchedMix = useMemo<HomeFeedMix | null>(() => {
    if (!type.startsWith("mix-")) return null;
    const mixes = feedData?.mixes || storedFeed?.mixes || [];
    return (
      mixes.find((m) => (m.id || "").toLowerCase().replace(/_/g, "-") === type) || null
    );
  }, [type, feedData, storedFeed]);

  const config: SectionConfig = useMemo(() => {
    if (matchedMix) {
      return {
        title: matchedMix.title,
        subtitle: matchedMix.description || `${matchedMix.genre} chart-toppers & essentials`,
        icon: Disc3,
        query: `${matchedMix.genre} hits`,
      };
    }
    if (type && SECTION_CONFIGS[type]) {
      return SECTION_CONFIGS[type];
    }
    const cleanLabel = type
      ? type
          .replace(/^mix-/, "")
          .split("-")
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(" ")
      : "Collection";
    return {
      title: type.startsWith("mix-") ? `${cleanLabel} Mix` : cleanLabel,
      subtitle: "Explore curated music tracks",
      icon: Radio,
      query: cleanLabel || "music",
    };
  }, [type, matchedMix]);

  const subtitle =
    type === "most-played" && history && history.length > 0
      ? t("most_played_subtitle", "Your heavy rotation on repeat")
      : config.subtitle;

  const initialSeedSongs = useMemo<Song[]>(() => {
    const fromMem = type ? sectionMemoryCache.get(`${getActiveRegionCode()}:${type}`) : null;
    if (Array.isArray(fromMem) && fromMem.length > 0) return fromMem;
    if (matchedMix?.songs?.length) return matchedMix.songs;
    if (config.feedKey && storedFeed && Array.isArray((storedFeed as any)[config.feedKey])) {
      return (storedFeed as any)[config.feedKey];
    }
    return [];
  }, [type, matchedMix, config.feedKey, storedFeed]);

  const [songs, setSongs] = useState<Song[]>(initialSeedSongs);

  // Pre-warm top 8 visible tracks in Section / Mix view for instant playback
  useEffect(() => {
    if (songs.length > 0) {
      prewarmDesktopTracks(songs, 8);
    }
  }, [songs]);
  const [loading, setLoading] = useState(
    initialSeedSongs.length === 0 &&
      !config.isMixesOverview &&
      (!computedMostPlayed || computedMostPlayed.length === 0)
  );
  const [backendArtists, setBackendArtists] = useState<Artist[]>(
    () => sectionMemoryCache.get(`${getActiveRegionCode()}:backend-top-artists`) || []
  );

  useEffect(() => {
    let mounted = true;
    if (!type) return;

    const isNewSection = currentSectionRef.current !== type;
    if (isNewSection) {
      currentSectionRef.current = type;
    }

    if (type === "most-played") {
      if (computedMostPlayed && computedMostPlayed.length > 0) {
        setSongs((current) => (isNewSection || current.length === 0 ? computedMostPlayed : current));
        setLoading(false);
        return;
      }
    }

    const memKey = `${getActiveRegionCode()}:${type}`;
    const existing = sectionMemoryCache.get(memKey);
    if (existing && existing.length > 0) {
      setSongs(existing);
      setLoading(false);
    } else if (initialSeedSongs.length > 0) {
      setSongs(initialSeedSongs);
      setLoading(false);
    } else {
      setLoading(true);
      if (isNewSection) {
        setSongs([]);
      }
    }

    const fetchPromises: Promise<any>[] = [api.get("/music/feed")];
    if (config.isArtistsView) {
      fetchPromises.push(api.get("/music/top-artists").catch(() => ({ data: [] })));
    }

    Promise.all(fetchPromises)
      .then(async (results) => {
        if (!mounted) return;
        const feedRes = results[0];
        const rawFeed = feedRes?.data || {};
        const feed: FeedData = rawFeed?.popular
          ? rawFeed
          : rawFeed?.mixes?.popular
            ? rawFeed.mixes
            : rawFeed;
        setFeedData(feed);
        const resolvedCc = feed?.region?.countryCode || getActiveRegionCode();
        if (feed?.region?.countryCode) {
          setActiveRegionCode(feed.region.countryCode, feed.region.countryName);
        }
        try {
          if (feed?.popular?.length) {
            localStorage.setItem(`av_home_feed_v17_${resolvedCc}`, JSON.stringify(feed));
          }
        } catch {}
        if (Array.isArray(feed?.top_artists)) {
          seedManyArtistPreviews(feed.top_artists);
        }

        if (config.isMixesOverview) {
          setLoading(false);
          return;
        }

        let list: Song[] = [];
        if (type.startsWith("mix-") && Array.isArray(feed?.mixes)) {
          const foundMix = feed.mixes.find(
            (m) => (m.id || "").toLowerCase().replace(/_/g, "-") === type
          );
          if (foundMix?.songs?.length) {
            list = foundMix.songs;
          }
        } else if (config.feedKey && (feed as any)[config.feedKey]?.length > 0) {
          list = (feed as any)[config.feedKey];
        }

        if (config.isArtistsView && results[1]?.data) {
          const loadedArtists = results[1].data;
          seedManyArtistPreviews(loadedArtists);
          sectionMemoryCache.set(`${resolvedCc}:backend-top-artists`, loadedArtists);
          setBackendArtists(loadedArtists);
        } else if (list.length < 20 && !config.isArtistsView) {
          try {
            const searchRes = await api.get("/music/search", {
              params: { q: config.query, limit: 60 },
            });
            if (searchRes.data?.songs?.length > 0) {
              list = searchRes.data.songs;
            }
          } catch {}
        }

        if (mounted && list.length > 0) {
          sectionMemoryCache.set(`${resolvedCc}:${type}`, list);
          setSongs(list);
        }
      })
      .catch(async () => {
        if (!mounted) return;
        try {
          if (!config.isArtistsView && !config.isMixesOverview) {
            const searchRes = await api.get("/music/search", {
              params: { q: config.query, limit: 60 },
            });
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
  }, [
    type,
    config.feedKey,
    config.query,
    config.isArtistsView,
    config.isMixesOverview,
    computedMostPlayed,
    initialSeedSongs,
  ]);

  const topArtistsList = useMemo(() => {
    if (!config.isArtistsView) return [];
    return extractSystemTopArtists(backendArtists, history, favorites, feedData);
  }, [config.isArtistsView, backendArtists, history, favorites, feedData]);

  const [searchedArtists, setSearchedArtists] = useState<ArtistEntry[]>([]);
  const [searchingArtists, setSearchingArtists] = useState(false);

  useEffect(() => {
    if (!config.isArtistsView || !filterQuery) {
      setSearchedArtists([]);
      setSearchingArtists(false);
      return;
    }

    const cacheKey = `top-artists-query-${filterQuery}`;
    const cachedSearch = sectionMemoryCache.get(cacheKey);
    if (cachedSearch) {
      setSearchedArtists(cachedSearch);
      setSearchingArtists(false);
      return;
    }

    const controller = new AbortController();
    setSearchingArtists(true);
    const timer = setTimeout(() => {
      api
        .get("/music/top-artists", {
          params: { q: filterQuery },
          signal: controller.signal,
        })
        .then((res) => {
          if (Array.isArray(res.data)) {
            const formatted = extractSystemTopArtists(res.data, [], [], null);
            sectionMemoryCache.set(cacheKey, formatted);
            setSearchedArtists(formatted);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!controller.signal.aborted) {
            setSearchingArtists(false);
          }
        });
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [config.isArtistsView, filterQuery]);

  const filteredArtists = useMemo(() => {
    if (!filterQuery) return topArtistsList;
    const normFilter = filterQuery.replace(/[-_.'’`]/g, " ").replace(/\s+/g, " ").trim();
    const compactFilter = normFilter.replace(/\s+/g, "");

    const localMatches = topArtistsList.filter((a) => {
      const normName = (a.name || "")
        .toLowerCase()
        .replace(/[-_.'’`]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      const compactName = normName.replace(/\s+/g, "");
      const matchName =
        normName.includes(normFilter) ||
        (compactFilter.length >= 2 && compactName.includes(compactFilter));
      const matchGenre = a.genre?.toLowerCase().includes(normFilter);
      return matchName || matchGenre;
    });

    if (searchedArtists.length === 0) return localMatches;

    const merged: typeof topArtistsList = [...localMatches];
    const seenKeys = new Set(
      localMatches.map((a) =>
        (a.name || "").toLowerCase().replace(/[-_.'’`\s]/g, "")
      )
    );

    for (const sa of searchedArtists) {
      const key = (sa.name || "").toLowerCase().replace(/[-_.'’`\s]/g, "");
      if (!key || seenKeys.has(key)) continue;
      seenKeys.add(key);
      merged.push(sa);
    }

    return merged;
  }, [topArtistsList, filterQuery, searchedArtists]);

  const effectiveSongs = songs;

  const filteredSongs = useMemo(() => {
    if (!filterQuery) return effectiveSongs;
    return effectiveSongs.filter((s) => {
      const matchTitle = s.title?.toLowerCase().includes(filterQuery);
      const matchArtist = s.artist?.toLowerCase().includes(filterQuery);
      const matchAlbum = s.album?.toLowerCase().includes(filterQuery);
      return matchTitle || matchArtist || matchAlbum;
    });
  }, [effectiveSongs, filterQuery]);

  const filteredMixes = useMemo<HomeFeedMix[]>(() => {
    const allMixes = feedData?.mixes || storedFeed?.mixes || [];
    if (!filterQuery) return allMixes;
    return allMixes.filter(
      (m) =>
        m.title?.toLowerCase().includes(filterQuery) ||
        m.genre?.toLowerCase().includes(filterQuery) ||
        m.description?.toLowerCase().includes(filterQuery)
    );
  }, [feedData, storedFeed, filterQuery]);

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

  return (
    <div className="w-full pb-16 animate-fade-in space-y-6">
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
              {subtitle} •{" "}
              <span className="font-semibold tabular-nums text-foreground/85">
                {config.isArtistsView
                  ? `${filteredArtists.length} ${
                      filteredArtists.length === 1 ? "artist" : "artists"
                    }`
                  : config.isMixesOverview
                    ? `${filteredMixes.length} ${filteredMixes.length === 1 ? "mix" : "mixes"}`
                    : `${filteredSongs.length} ${filteredSongs.length === 1 ? "song" : "songs"}`}
              </span>
            </p>
          </div>

          {!config.isArtistsView && !config.isMixesOverview && (
            <div className="flex items-center gap-2.5 shrink-0 ml-10 sm:ml-11 md:ml-0">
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

      {config.isMixesOverview ? (
        loading && filteredMixes.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-28 gap-3">
            <Loader2 className="animate-spin text-primary" size={32} />
            <p className="text-xs font-medium text-muted-foreground">Loading personalized mixes...</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5 sm:gap-4 md:gap-5 pt-2">
            {filteredMixes.map((mix) => (
              <MixCard key={mix.id} mix={mix} testid={`section-mix-${mix.id}`} />
            ))}
          </div>
        )
      ) : config.isArtistsView ? (
        (loading && topArtistsList.length === 0) ||
        (searchingArtists && filteredArtists.length === 0) ? (
          <div className="flex flex-col items-center justify-center py-28 gap-3">
            <Loader2 className="animate-spin text-primary" size={32} />
            <p className="text-xs font-medium text-muted-foreground">
              {filterQuery ? `Searching artists for "${filterQuery}"...` : "Loading top artists..."}
            </p>
          </div>
        ) : filteredArtists.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <Users size={40} className="text-muted-foreground mb-3 opacity-50" />
            <p className="text-muted-foreground text-sm">No artists match your search filter</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4 sm:gap-6 pt-2">
            {filteredArtists.map((artist, idx) => {
              const artSrc = resolveUrl(
                getOfficialArtistPortrait(artist.name) || artist.coverUrl || ""
              );
              return (
                <div
                  key={artist.name}
                  onMouseEnter={() => prefetchArtistProfile(artist.name, artist)}
                  onTouchStart={() => prefetchArtistProfile(artist.name, artist)}
                  onClick={() => navigate(`/artist/${encodeURIComponent(artist.name)}`)}
                  className="group flex flex-col items-center text-center cursor-pointer p-3.5 rounded-2xl bg-card/40 hover:bg-card/80 border border-border/50 hover:border-border transition-all duration-300 hover:scale-105 hover:shadow-lg select-none touch-manipulation"
                >
                  <div className="relative aspect-square w-full rounded-full overflow-hidden bg-elevated shadow-md mb-3 flex items-center justify-center">
                    {artSrc ? (
                      <img
                        src={artSrc}
                        alt={artist.name}
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        onError={(e) => {
                          (e.currentTarget as HTMLElement).style.display = "none";
                        }}
                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110 pointer-events-none"
                      />
                    ) : (
                      <User size={34} className="text-muted-foreground/45" />
                    )}
                    <div className="absolute top-2 left-2 min-w-[26px] h-6 px-1.5 rounded-full bg-black/80 backdrop-blur-md flex items-center justify-center text-xs font-bold tabular-nums text-white border border-white/15 shadow-xs">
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
              );
            })}
          </div>
        )
      ) : loading && songs.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-28 gap-3">
          <Loader2 className="animate-spin text-primary" size={32} />
          <p className="text-xs font-medium text-muted-foreground">Loading chart songs...</p>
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
      )}
    </div>
  );
}
