import React, { useEffect, useState, useMemo, useRef } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { api, resolveUrl } from "@/lib/api";
import { usePlayer } from "@/context/PlayerContext";
import { useLanguage } from "@/context/LanguageContext";
import { SongRow } from "@/components/SongRow";
import { toast } from "sonner";
import {
  Play,
  Pause,
  Shuffle,
  BadgeCheck,
  ChevronLeft,
  SearchX,
  MoreHorizontal,
  Copy,
  Radio,
  Share2,
} from "lucide-react";
import { Song } from "@/types";

interface ArtistInfo {
  name: string;
  coverUrl: string;
  genre: string;
  nb_fan?: number;
  related_artists?: Array<{ name: string; coverUrl?: string }>;
  musicbrainz?: {
    country?: string;
    tags?: string[];
  };
}

const normalizeArtistName = (str = ""): string => {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w\s&,-]/g, "")
    .trim();
};

const artistCache = new Map<string, { songs: Song[]; artistInfo: ArtistInfo }>();

export default function ArtistProfile() {
  const { name } = useParams<{ name: string }>();
  const [searchParams] = useSearchParams();
  const filterQuery = (searchParams.get("filter") || "").toLowerCase().trim();

  const artistName = decodeURIComponent(name || "");
  const { playCollection, currentSong, isPlaying, togglePlay } = usePlayer();
  const { t } = useLanguage();
  const navigate = useNavigate();

  const rawCache = artistCache.get(artistName.toLowerCase());
  const cachedData = rawCache && rawCache.songs && rawCache.songs.length > 0 ? rawCache : null;
  const [loading, setLoading] = useState(!cachedData);
  const [songs, setSongs] = useState<Song[]>(cachedData?.songs || []);
  const [artistInfo, setArtistInfo] = useState<ArtistInfo | null>(cachedData?.artistInfo || null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const filteredSongs = useMemo(() => {
    if (!filterQuery) return songs;
    return songs.filter((s) => {
      const titleMatch = s.title?.toLowerCase().includes(filterQuery);
      const albumMatch = s.album?.toLowerCase().includes(filterQuery);
      return titleMatch || albumMatch;
    });
  }, [songs, filterQuery]);

  const checkFollowStatus = (artist: string): boolean => {
    try {
      const followed: string[] = JSON.parse(localStorage.getItem("av_followed_artists") || "[]");
      return followed.some((a) => a?.toLowerCase().trim() === artist?.toLowerCase().trim());
    } catch {
      return false;
    }
  };

  const [isFollowing, setIsFollowing] = useState<boolean>(() => checkFollowStatus(artistName));

  useEffect(() => {
    setIsFollowing(checkFollowStatus(artistName));
  }, [artistName]);

  const toggleFollow = () => {
    setIsFollowing((prev) => {
      const next = !prev;
      try {
        const followed: string[] = JSON.parse(localStorage.getItem("av_followed_artists") || "[]");
        const updated = next
          ? Array.from(
              new Set([
                ...followed.filter(
                  (a) => a?.toLowerCase().trim() !== artistName.toLowerCase().trim()
                ),
                artistName.trim(),
              ])
            )
          : followed.filter((a) => a?.toLowerCase().trim() !== artistName.toLowerCase().trim());
        localStorage.setItem("av_followed_artists", JSON.stringify(updated));
      } catch {}
      return next;
    });
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", handleClickOutside);
    return () => window.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    let mounted = true;
    const cacheKey = artistName.toLowerCase();
    const rawExisting = artistCache.get(cacheKey);
    const existing =
      rawExisting && rawExisting.songs && rawExisting.songs.length > 0 ? rawExisting : null;

    if (existing) {
      setSongs(existing.songs);
      setArtistInfo(existing.artistInfo);
      setLoading(false);
    } else {
      setLoading(true);
    }

    const normalizedName = normalizeArtistName(artistName);
    const queries = [artistName];
    if (normalizedName && normalizedName.toLowerCase() !== artistName.toLowerCase()) {
      queries.push(normalizedName);
    }

    if (
      artistName.includes("&") ||
      artistName.includes(",") ||
      artistName.toLowerCase().includes("feat")
    ) {
      const parts = artistName
        .split(/&|,|\bfeat\.?\b|\bft\.?\b/i)
        .map((p) => p.trim())
        .filter((p) => p.length > 1);
      parts.forEach((p) => {
        if (!queries.includes(p)) queries.push(p);
        const normP = normalizeArtistName(p);
        if (normP && !queries.includes(normP)) queries.push(normP);
      });
    }

    Promise.all([
      ...queries.map((q) =>
        api
          .get("/music/search", { params: { q, limit: 100 } })
          .catch(() => ({ data: { songs: [], artists: [] } }))
      ),
      api.get(`/music/artist/${encodeURIComponent(artistName)}`).catch(() => ({ data: null })),
    ])
      .then((responses) => {
        if (!mounted) return;

        const songMap = new Map<string, Song>();
        let foundArtist: any = null;

        const deezerRes = responses[responses.length - 1]?.data;
        const searchResponses = responses.slice(0, responses.length - 1);

        searchResponses.forEach((res) => {
          const resSongs: Song[] = res.data?.songs || [];
          const resArtists: any[] = res.data?.artists || [];

          if (!foundArtist) {
            foundArtist =
              resArtists.find(
                (a) =>
                  a.name?.toLowerCase() === artistName.toLowerCase() ||
                  normalizeArtistName(a.name?.toLowerCase()) === normalizedName.toLowerCase()
              ) || resArtists[0];
          }

          resSongs.forEach((s) => {
            if (s && s.id && !songMap.has(s.id)) {
              songMap.set(s.id, s);
            }
          });
        });

        if (deezerRes?.topTracks && Array.isArray(deezerRes.topTracks)) {
          deezerRes.topTracks.forEach((s: Song) => {
            if (s && s.id && !songMap.has(s.id)) {
              songMap.set(s.id, s);
            }
          });
        }

        let finalSongs = Array.from(songMap.values());

        finalSongs.sort((a, b) => {
          const aArtist = a.artist?.toLowerCase() || "";
          const bArtist = b.artist?.toLowerCase() || "";
          const target = artistName.toLowerCase();
          const aExact = aArtist === target ? 3 : aArtist.includes(target) ? 2 : 1;
          const bExact = bArtist === target ? 3 : bArtist.includes(target) ? 2 : 1;
          return bExact - aExact;
        });

        let bestCover =
          foundArtist?.coverUrl || foundArtist?.picture || finalSongs[0]?.coverUrl || "";

        if (bestCover.includes("100x100")) {
          bestCover = bestCover.replace("100x100bb", "600x600bb").replace("100x100", "600x600");
        }

        const deezerCover = deezerRes?.coverUrl || deezerRes?.image || deezerRes?.picture;
        const resolvedCover = deezerCover || bestCover;
        const info: ArtistInfo = {
          name: deezerRes?.name || foundArtist?.name || artistName,
          coverUrl: resolvedCover,
          genre: foundArtist?.genre || finalSongs[0]?.genre || "Pop / R&B",
          nb_fan: deezerRes?.nb_fan || 0,
          related_artists: deezerRes?.related_artists || [],
          musicbrainz: deezerRes?.musicbrainz || {},
        };

        artistCache.set(cacheKey, { songs: finalSongs, artistInfo: info });

        setSongs(finalSongs);
        setArtistInfo(info);
      })
      .catch(() => {
        if (mounted && !existing) setSongs([]);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [artistName]);

  const monthlyListeners = useMemo(() => {
    if (artistInfo?.nb_fan && artistInfo.nb_fan > 0) {
      return new Intl.NumberFormat().format(artistInfo.nb_fan);
    }
    let hash = 0;
    for (let i = 0; i < artistName.length; i++) {
      hash = (hash << 5) - hash + artistName.charCodeAt(i);
      hash |= 0;
    }
    const base = 12000000 + Math.abs(hash % 95000000);
    return new Intl.NumberFormat().format(base);
  }, [artistName, artistInfo?.nb_fan]);

  const isCurrentArtistPlaying = useMemo(() => {
    return isPlaying && currentSong?.artist?.toLowerCase().includes(artistName.toLowerCase());
  }, [isPlaying, currentSong, artistName]);

  const handlePlayArtist = (doShuffle = false) => {
    if (songs.length === 0) return;
    if (isCurrentArtistPlaying && !doShuffle) {
      togglePlay();
      return;
    }
    playCollection(songs, 0, doShuffle);
  };

  const copyArtistLink = () => {
    navigator.clipboard?.writeText(window.location.href);
    toast.success("Artist link copied to clipboard");
    setMenuOpen(false);
  };

  const shareArtist = () => {
    const text = `Listen to ${artistName} on Auravibe!`;
    const url = window.location.href;
    window.open(
      `https://twitter.com/intent/tweet?text=${encodeURIComponent(
        text
      )}&url=${encodeURIComponent(url)}`,
      "_blank"
    );
    setMenuOpen(false);
  };

  const displayCover = artistInfo?.coverUrl || songs[0]?.coverUrl || "";

  if (!loading && (!songs || songs.length === 0)) {
    return (
      <div className="flex flex-col items-center justify-center py-28 text-center animate-fade-in">
        <SearchX size={48} className="text-muted-foreground mb-4" />
        <h2 className="font-display text-2xl font-bold text-foreground">
          No songs found for "{artistName}"
        </h2>
        <p className="text-muted-foreground mt-1 max-w-sm">
          We couldn't retrieve tracks for this artist right now.
        </p>
        <button
          onClick={() => navigate(-1)}
          className="mt-6 px-5 py-2.5 rounded-full bg-primary text-primary-foreground font-medium text-sm hover:scale-105 transition-transform"
        >
          Go Back
        </button>
      </div>
    );
  }

  return (
    <div className="animate-fade-in pb-16 space-y-6">
      <div className="relative rounded-3xl overflow-hidden min-h-[300px] md:h-[340px] flex flex-col justify-end p-6 md:p-10 bg-gradient-to-r from-[#1c1218] via-[#121217] to-[#0c0c10] border border-border/60 shadow-lg">
        <div className="absolute inset-0 overflow-hidden">
          <img
            src={resolveUrl(displayCover)}
            alt={artistInfo?.name || artistName}
            className="w-full h-full object-cover object-center opacity-45 md:opacity-60 scale-105 blur-xs transition-all duration-700"
          />
          <div className="absolute inset-0 bg-gradient-to-t md:bg-gradient-to-r from-background via-background/90 md:via-background/80 to-transparent" />
        </div>

        <button
          onClick={() => navigate(-1)}
          className="absolute top-5 left-5 md:top-6 md:left-6 z-20 w-10 h-10 rounded-full bg-black/40 hover:bg-black/70 backdrop-blur-md flex items-center justify-center text-white transition-all cursor-pointer shadow-md"
          aria-label="Back"
        >
          <ChevronLeft size={22} />
        </button>

        <div className="relative z-10 space-y-2 max-w-3xl">
          <div className="flex items-center gap-2 text-white">
            <BadgeCheck size={20} className="text-[#38bdf8] fill-[#0284c7]" />
            <span className="text-sm font-medium tracking-normal text-white/95">
              Verified Artist
            </span>
          </div>

          <h1 className="font-display text-4xl sm:text-5xl md:text-6xl font-black text-white tracking-tight drop-shadow-lg leading-tight">
            {artistInfo?.name || artistName}
          </h1>

          <p className="text-sm md:text-base font-medium text-white/85 drop-shadow-xs pt-1">
            <span className="font-bold text-white">{monthlyListeners}</span> monthly listeners
            {artistInfo?.musicbrainz?.country && (
              <span className="ml-2 px-2 py-0.5 rounded-full text-xs font-mono font-semibold bg-white/15 text-white/90">
                {artistInfo.musicbrainz.country}
              </span>
            )}
          </p>
          {artistInfo?.musicbrainz?.tags && artistInfo.musicbrainz.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {artistInfo.musicbrainz.tags.slice(0, 4).map((tag, idx) => (
                <span
                  key={idx}
                  className="text-[11px] font-mono text-white/70 bg-black/30 backdrop-blur-xs px-2 py-0.5 rounded-md border border-white/10"
                >
                  #{tag}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="py-2 flex items-center gap-4 md:gap-5 border-b border-border/40 pb-6">
        <button
          onClick={() => handlePlayArtist(false)}
          className="w-14 h-14 rounded-full bg-primary text-primary-foreground hover:-translate-y-[1px] active:scale-[0.97] flex items-center justify-center shadow-none transition-all cursor-pointer"
          aria-label={isCurrentArtistPlaying ? "Pause" : "Play"}
          data-testid="artist-play-all"
        >
          {isCurrentArtistPlaying ? (
            <Pause size={24} className="fill-current" />
          ) : (
            <Play size={24} className="fill-current ml-0.5" />
          )}
        </button>

        <button
          onClick={() => handlePlayArtist(true)}
          className="w-10 h-10 rounded-full border border-border/80 bg-card/60 hover:bg-card text-muted-foreground hover:text-foreground flex items-center justify-center transition-all cursor-pointer hover:scale-105"
          aria-label="Shuffle play"
        >
          <Shuffle size={18} />
        </button>

        <button
          onClick={toggleFollow}
          className={`px-5 py-2 rounded-full text-xs font-bold uppercase tracking-wider transition-all border cursor-pointer ${
            isFollowing
              ? "bg-primary/10 border-primary text-primary shadow-xs"
              : "border-border/80 hover:border-foreground bg-transparent text-foreground hover:scale-105"
          }`}
        >
          {isFollowing ? "Following" : "Follow"}
        </button>

        <div className="relative" ref={menuRef}>
          <button
            onClick={() => setMenuOpen((prev) => !prev)}
            className="w-10 h-10 rounded-full border border-border/60 bg-card/40 hover:bg-card text-muted-foreground hover:text-foreground flex items-center justify-center transition-all cursor-pointer hover:scale-105"
            aria-label="More options"
          >
            <MoreHorizontal size={20} />
          </button>

          {menuOpen && (
            <div className="absolute left-0 mt-2 w-52 rounded-xl bg-card/95 backdrop-blur-xl border border-border shadow-2xl py-1.5 z-30 animate-fade-in">
              <button
                onClick={copyArtistLink}
                className="w-full px-4 py-2.5 text-xs font-medium text-foreground hover:bg-accent flex items-center gap-2.5 transition-colors text-left"
              >
                <Copy size={15} className="text-muted-foreground" /> Copy link to artist
              </button>
              <button
                onClick={() => {
                  handlePlayArtist(true);
                  setMenuOpen(false);
                }}
                className="w-full px-4 py-2.5 text-xs font-medium text-foreground hover:bg-accent flex items-center gap-2.5 transition-colors text-left"
              >
                <Radio size={15} className="text-muted-foreground" /> Play Artist Radio
              </button>
              <button
                onClick={shareArtist}
                className="w-full px-4 py-2.5 text-xs font-medium text-foreground hover:bg-accent flex items-center gap-2.5 transition-colors text-left"
              >
                <Share2 size={15} className="text-muted-foreground" /> Share on X
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="px-6 md:px-10 pt-8">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-2xl font-bold tracking-tight text-foreground">
            {filterQuery ? `Songs matching "${filterQuery}"` : "Popular"}
          </h2>
          {filterQuery && (
            <span className="text-xs font-mono text-muted-foreground">
              {filteredSongs.length} {filteredSongs.length === 1 ? "song" : "songs"} found
            </span>
          )}
        </div>

        {loading && songs.length === 0 ? (
          <div className="space-y-3 animate-pulse">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div
                key={i}
                className="flex items-center gap-4 p-2 rounded-xl bg-card/20 border border-border/30"
              >
                <div className="w-6 h-4 bg-muted/40 rounded-sm" />
                <div className="w-10 h-10 bg-muted/50 rounded-lg shrink-0" />
                <div className="flex-1 space-y-1.5">
                  <div className="w-1/3 h-3.5 bg-muted/60 rounded-sm" />
                  <div className="w-1/5 h-2.5 bg-muted/30 rounded-sm" />
                </div>
                <div className="w-16 h-3 bg-muted/30 rounded-sm hidden sm:block" />
                <div className="w-10 h-3 bg-muted/30 rounded-sm" />
              </div>
            ))}
          </div>
        ) : filteredSongs.length === 0 ? (
          <div className="py-12 text-center text-muted-foreground flex flex-col items-center justify-center">
            <SearchX size={36} className="text-muted-foreground/60 mb-2" />
            <p className="text-sm font-medium">No songs found matching "{filterQuery}"</p>
            <p className="text-xs text-muted-foreground/80 mt-1">
              Try checking the spelling or searching another song title.
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            {filteredSongs.map((song, index) => (
              <SongRow
                key={song.id || index}
                song={song}
                list={filteredSongs}
                index={index}
                number={index + 1}
                testid={`artist-song-${index}`}
              />
            ))}
          </div>
        )}

        {artistInfo?.related_artists && artistInfo.related_artists.length > 0 && (
          <div className="mt-12 pt-6 border-t border-border/40">
            <h2 className="font-display text-2xl font-bold tracking-tight text-foreground mb-4">
              Fans Also Like
            </h2>
            <div className="flex gap-4 overflow-x-auto scrollbar-hide pb-4 -mx-1 px-1">
              {artistInfo.related_artists.map((rel, idx) => (
                <div
                  key={idx}
                  onClick={() => navigate(`/artist/${encodeURIComponent(rel.name)}`)}
                  className="flex flex-col items-center gap-2.5 p-3 rounded-2xl hover:bg-card/80 transition-all cursor-pointer group shrink-0 w-36"
                >
                  <div className="w-28 h-28 rounded-full overflow-hidden shadow-md group-hover:scale-105 transition-transform bg-muted border border-border/60">
                    <img
                      src={resolveUrl(rel.coverUrl)}
                      alt={rel.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <span className="font-display font-semibold text-sm text-foreground text-center line-clamp-1 group-hover:text-primary transition-colors">
                    {rel.name}
                  </span>
                  <span className="text-[11px] font-mono text-muted-foreground">Artist</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
