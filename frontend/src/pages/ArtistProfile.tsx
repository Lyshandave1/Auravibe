import { useEffect, useState, useMemo, useRef } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { api, resolveUrl } from "@/lib/api";
import { usePlayer } from "@/context/PlayerContext";
import { useData } from "@/context/DataContext";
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

const normalizeSongTitle = (title: string): string => {
  if (!title) return "";
  const cleaned = title
    .toLowerCase()
    .replace(
      /\s*[\(\[](?:feat\.?|featuring|ft\.?|with|remastered|remaster|live|mono|stereo|anniversary|deluxe|version|ver\.?|edit|bonus|original|ost|soundtrack|from\s+|radio|mix|collection|greatest hits|acoustic|explicit|clean).*?[\)\]]/gi,
      ""
    )
    .replace(/\s*-\s*(?:single|ep|remastered.*|live.*|acoustic.*|version.*|edit.*)$/gi, "")
    .trim();
  // Strip punctuation and symbols while preserving all Unicode alphanumeric characters (Latin, Japanese, Korean, Tagalog, etc.)
  const alphanumeric = cleaned.replace(/[\s\-_.,!?'"()[\]{}:;/\\~`@#$%^&*+=<>|’‘“”]/g, "");
  return alphanumeric || cleaned;
};

const normalizeArtistKey = (name?: string): string => {
  if (!name) return "";
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[-_.'’`]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
};

const isSingleArtistNameMatch = (candidate: string, target: string): boolean => {
  const cNorm = normalizeArtistKey(candidate);
  const tNorm = normalizeArtistKey(target);
  if (!cNorm || !tNorm) return false;
  if (cNorm === tNorm) return true;
  const cCompact = cNorm.replace(/\s+/g, "");
  const tCompact = tNorm.replace(/\s+/g, "");
  if (cCompact.length >= 4 && cCompact === tCompact) return true;
  return false;
};

const isStrictArtistMatch = (
  trackArtist?: string,
  targetArtist?: string,
  trackTitle?: string
): boolean => {
  if (!trackArtist || !targetArtist) return false;
  if (isSingleArtistNameMatch(trackArtist, targetArtist)) return true;

  const delimiterRegex =
    /,\s*|\s+(?:&|\/|\+|\bfeat\b\.?|\bfeaturing\b|\bft\b\.?|\bwith\b|\bx\b|\band\b)\s+/i;
  const parts = trackArtist
    .replace(/[\(\[\)\]]/g, " ")
    .split(delimiterRegex)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.some((p) => isSingleArtistNameMatch(p, targetArtist))) return true;

  if (trackTitle) {
    const bracketMatches = Array.from(
      trackTitle.matchAll(/[\(\[](?:feat\.?|featuring|ft\.?|with)\s+([^\)\]]+)[\)\]]/gi)
    );
    for (const match of bracketMatches) {
      if (match[1]) {
        const featParts = match[1]
          .split(delimiterRegex)
          .map((p) => p.trim())
          .filter(Boolean);
        if (featParts.some((p) => isSingleArtistNameMatch(p, targetArtist))) return true;
      }
    }

    const inlineFeatMatch = trackTitle.match(
      /\b(?:feat\.?|featuring|ft\.?)\s+([^\(\[\)\]-]+)/i
    );
    if (inlineFeatMatch && inlineFeatMatch[1]) {
      const featParts = inlineFeatMatch[1]
        .split(delimiterRegex)
        .map((p) => p.trim())
        .filter(Boolean);
      if (featParts.some((p) => isSingleArtistNameMatch(p, targetArtist))) return true;
    }
  }

  return false;
};

const artistCache = new Map<string, { songs: Song[]; artistInfo: ArtistInfo }>();

export default function ArtistProfile() {
  const { name } = useParams<{ name: string }>();
  const [searchParams] = useSearchParams();
  const filterQuery = (searchParams.get("filter") || "").toLowerCase().trim();

  const artistName = decodeURIComponent(name || "");
  const { playCollection, currentSong, isPlaying, togglePlay } = usePlayer();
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

  const { isFollowingArtist, toggleFollowArtist } = useData();
  const isFollowing = isFollowingArtist(artistName);

  const toggleFollow = async () => {
    const cover = artistInfo?.coverUrl || "";
    await toggleFollowArtist(artistName, cover);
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

    // Fetch authoritative artist details from backend (which uses verified iTunes lookup + DB merge)
    api
      .get(`/music/artist/${encodeURIComponent(artistName)}`)
      .then((res) => {
        if (!mounted) return;
        const data = res.data;
        if (!data) return;

        // Strictly verify every single track belongs to this artist
        const matchedTracks: Song[] = (data.topTracks || []).filter((s: Song) =>
          isStrictArtistMatch(s.artist, artistName, s.title)
        );

        // Deduplicate songs by normalized title so compilation/remaster duplicates never show
        const seenTitles = new Set<string>();
        const verifiedTracks: Song[] = [];
        for (const track of matchedTracks) {
          const normKey = normalizeSongTitle(track.title);
          if (!normKey || seenTitles.has(normKey)) continue;
          seenTitles.add(normKey);
          verifiedTracks.push(track);
        }

        let resolvedCover = data.coverUrl || data.image || verifiedTracks[0]?.coverUrl || "";
        if (resolvedCover.includes("100x100")) {
          resolvedCover = resolvedCover
            .replace("100x100bb", "600x600bb")
            .replace("100x100", "600x600");
        }

        const info: ArtistInfo = {
          name: data.name || artistName,
          coverUrl: resolvedCover,
          genre: data.genre || verifiedTracks[0]?.genre || "Pop / R&B",
          nb_fan: data.nb_fan || data.monthlyListeners || 0,
          related_artists: data.related_artists || [],
          musicbrainz: data.musicbrainz || {},
        };

        artistCache.set(cacheKey, { songs: verifiedTracks, artistInfo: info });
        setSongs(verifiedTracks);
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
    const count = songs.length;
    const est = count >= 20 ? 850000 : count >= 5 ? 120000 : count >= 1 ? 12500 : 1500;
    return new Intl.NumberFormat().format(est);
  }, [artistInfo?.nb_fan, songs.length]);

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
          <div className="absolute inset-0 bg-gradient-to-t md:bg-gradient-to-r from-black/90 via-black/60 to-black/20" />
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

      <div className="py-2 px-0 sm:px-2 md:px-4 flex items-center gap-4 md:gap-5 border-b border-border/40 pb-6">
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

      <div className="w-full px-0 sm:px-2 md:px-4 pt-6 md:pt-8">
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
            <p className="text-sm font-medium">No songs by {artistName} matching "{filterQuery}"</p>
            <p className="text-xs text-muted-foreground/80 mt-1 max-w-sm">
              Looking for another artist, song, or album?
            </p>
            <button
              onClick={() => navigate(`/search?q=${encodeURIComponent(filterQuery)}`)}
              className="mt-4 px-4 py-2 rounded-full bg-primary text-xs font-semibold text-primary-foreground hover:scale-105 active:scale-95 transition-transform cursor-pointer shadow-md shadow-primary/20"
            >
              Search all artists & songs for "{filterQuery}"
            </button>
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
