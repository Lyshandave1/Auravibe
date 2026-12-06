import { useEffect, useState, useMemo, useRef } from "react";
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
  Loader2,
  ChevronLeft,
  SearchX,
  MoreHorizontal,
  Copy,
  Radio,
  Share2,
} from "lucide-react";

// Helper to strip special accents, unicode glyphs (e.g., Ȳ -> Y, é -> e) for reliable music search
const normalizeArtistName = (str = "") => {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w\s&,-]/g, "")
    .trim();
};

const artistCache = new Map();

export default function ArtistProfile() {
  const { name } = useParams();
  const [searchParams] = useSearchParams();
  const filterQuery = (searchParams.get("filter") || "").toLowerCase().trim();

  const artistName = decodeURIComponent(name || "");
  const { playCollection, currentSong, isPlaying, togglePlay } = usePlayer();
  const { t } = useLanguage();
  const navigate = useNavigate();

  const rawCache = artistCache.get(artistName.toLowerCase());
  const cachedData = rawCache && rawCache.songs && rawCache.songs.length > 0 ? rawCache : null;
  const [loading, setLoading] = useState(!cachedData);
  const [songs, setSongs] = useState(cachedData?.songs || []);
  const [artistInfo, setArtistInfo] = useState(cachedData?.artistInfo || null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  // Compute filtered songs list based on instant search
  const filteredSongs = useMemo(() => {
    if (!filterQuery) return songs;
    return songs.filter((s) => {
      const titleMatch = s.title?.toLowerCase().includes(filterQuery);
      const albumMatch = s.album?.toLowerCase().includes(filterQuery);
      return titleMatch || albumMatch;
    });
  }, [songs, filterQuery]);

  // Check if current artist is followed (case-insensitive)
  const checkFollowStatus = (name) => {
    try {
      const followed = JSON.parse(localStorage.getItem("av_followed_artists") || "[]");
      return followed.some((a) => a?.toLowerCase().trim() === name?.toLowerCase().trim());
    } catch {
      return false;
    }
  };

  // Persistent Follow state
  const [isFollowing, setIsFollowing] = useState(() => checkFollowStatus(artistName));

  // Sync follow state whenever artistName in URL changes
  useEffect(() => {
    setIsFollowing(checkFollowStatus(artistName));
  }, [artistName]);

  const toggleFollow = () => {
    setIsFollowing((prev) => {
      const next = !prev;
      try {
        const followed = JSON.parse(localStorage.getItem("av_followed_artists") || "[]");
        const updated = next
          ? Array.from(new Set([...followed.filter((a) => a?.toLowerCase().trim() !== artistName.toLowerCase().trim()), artistName.trim()]))
          : followed.filter((a) => a?.toLowerCase().trim() !== artistName.toLowerCase().trim());
        localStorage.setItem("av_followed_artists", JSON.stringify(updated));
      } catch {}
      return next;
    });
  };

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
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
    const existing = rawExisting && rawExisting.songs && rawExisting.songs.length > 0 ? rawExisting : null;

    if (existing) {
      setSongs(existing.songs);
      setArtistInfo(existing.artistInfo);
      setLoading(false);
    } else {
      setLoading(true);
    }

    // Prepare search queries: original name + normalized variation (e.g. DENȲ -> DENY)
    const normalizedName = normalizeArtistName(artistName);
    const queries = [artistName];
    if (normalizedName && normalizedName.toLowerCase() !== artistName.toLowerCase()) {
      queries.push(normalizedName);
    }

    // Split collaborative names (e.g. 'Adie & Janine Berdin')
    if (artistName.includes("&") || artistName.includes(",") || artistName.toLowerCase().includes("feat")) {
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

    Promise.all(
      queries.map((q) =>
        api.get("/music/search", { params: { q, limit: 50 } }).catch(() => ({ data: { songs: [], artists: [] } }))
      )
    )
      .then((responses) => {
        if (!mounted) return;

        const songMap = new Map();
        let foundArtist = null;

        // Process all responses and deduplicate songs
        responses.forEach((res) => {
          const resSongs = res.data?.songs || [];
          const resArtists = res.data?.artists || [];

          if (!foundArtist) {
            foundArtist = resArtists.find(
              (a) =>
                a.name?.toLowerCase() === artistName.toLowerCase() ||
                normalizeArtistName(a.name?.toLowerCase()) === normalizedName.toLowerCase()
            ) || resArtists[0];
          }

          resSongs.forEach((s) => {
            if (s && s.id && !songMap.has(s.id)) {
              // Check if song matches any of the queries (exact or normalized)
              const sArtist = s.artist?.toLowerCase() || "";
              const normSArtist = normalizeArtistName(sArtist);
              const matchesQuery = queries.some((q) => {
                const lowQ = q.toLowerCase();
                const normQ = normalizeArtistName(lowQ);
                return (
                  sArtist.includes(lowQ) ||
                  lowQ.includes(sArtist) ||
                  normSArtist.includes(normQ) ||
                  normQ.includes(normSArtist)
                );
              });
              if (matchesQuery) {
                songMap.set(s.id, s);
              }
            }
          });
        });

        let finalSongs = Array.from(songMap.values());

        // Fallback: if strict match filtered everything out, take raw response songs
        if (finalSongs.length === 0) {
          responses.forEach((res) => {
            (res.data?.songs || []).forEach((s) => {
              if (s && s.id && !songMap.has(s.id)) {
                songMap.set(s.id, s);
              }
            });
          });
          finalSongs = Array.from(songMap.values());
        }

        // Prioritize songs that match the exact artistName or collab title first
        finalSongs.sort((a, b) => {
          const aExact = a.artist?.toLowerCase().includes(artistName.toLowerCase()) ? 1 : 0;
          const bExact = b.artist?.toLowerCase().includes(artistName.toLowerCase()) ? 1 : 0;
          return bExact - aExact;
        });

        // Extract best artist cover and upgrade to 600x600 HD artwork
        let bestCover =
          foundArtist?.coverUrl ||
          foundArtist?.picture ||
          finalSongs[0]?.coverUrl ||
          "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=1200&q=85";

        if (bestCover.includes("100x100")) {
          bestCover = bestCover.replace("100x100bb", "600x600bb").replace("100x100", "600x600");
        }

        const info = {
          name: foundArtist?.name || artistName,
          coverUrl: bestCover,
          genre: foundArtist?.genre || finalSongs[0]?.genre || "Pop / R&B",
        };

        // Cache the artist data for instant subsequent opens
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

  // Generate a realistic monthly listener counter based on the name
  const monthlyListeners = useMemo(() => {
    let hash = 0;
    for (let i = 0; i < artistName.length; i++) {
      hash = (hash << 5) - hash + artistName.charCodeAt(i);
      hash |= 0;
    }
    const base = 12000000 + Math.abs(hash % 95000000);
    return new Intl.NumberFormat().format(base);
  }, [artistName]);

  const isCurrentArtistPlaying = useMemo(() => {
    return (
      isPlaying &&
      currentSong?.artist?.toLowerCase().includes(artistName.toLowerCase())
    );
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
    const text = `Listen to ${artistName} on AuraVibe!`;
    const url = window.location.href;
    window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`, "_blank");
    setMenuOpen(false);
  };

  const displayCover =
    artistInfo?.coverUrl ||
    songs[0]?.coverUrl ||
    "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=1200&q=85";

  if (!loading && (!songs || songs.length === 0)) {
    return (
      <div className="flex flex-col items-center justify-center py-28 text-center animate-fade-in">
        <SearchX size={48} className="text-muted-foreground mb-4" />
        <h2 className="font-display text-2xl font-bold text-foreground">No songs found for "{artistName}"</h2>
        <p className="text-muted-foreground mt-1 max-w-sm">We couldn't retrieve tracks for this artist right now.</p>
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
      {/* 1. Cinematic Hero Header - Rounded Corners & Margin like Home Banner */}
      <div className="relative rounded-3xl overflow-hidden min-h-[300px] md:h-[340px] flex flex-col justify-end p-6 md:p-10 bg-gradient-to-r from-[#1c1218] via-[#121217] to-[#0c0c10] border border-border/60 shadow-lg">
        {/* Background Image with Dark Cinematic Gradient */}
        <div className="absolute inset-0 overflow-hidden">
          <img
            src={resolveUrl(displayCover)}
            alt={artistInfo?.name || artistName}
            className="w-full h-full object-cover object-center opacity-45 md:opacity-60 scale-105 blur-xs transition-all duration-700"
          />
          <div className="absolute inset-0 bg-gradient-to-t md:bg-gradient-to-r from-background via-background/90 md:via-background/80 to-transparent" />
        </div>

        {/* Back navigation button */}
        <button
          onClick={() => navigate(-1)}
          className="absolute top-5 left-5 md:top-6 md:left-6 z-20 w-10 h-10 rounded-full bg-black/40 hover:bg-black/70 backdrop-blur-md flex items-center justify-center text-white transition-all cursor-pointer shadow-md"
          aria-label="Back"
        >
          <ChevronLeft size={22} />
        </button>

        {/* Artist Details Overlay */}
        <div className="relative z-10 space-y-2 max-w-3xl">
          {/* Verified Badge */}
          <div className="flex items-center gap-2 text-white">
            <BadgeCheck size={20} className="text-[#38bdf8] fill-[#0284c7]" />
            <span className="text-sm font-medium tracking-normal text-white/95">
              Verified Artist
            </span>
          </div>

          {/* Massive Artist Name */}
          <h1 className="font-display text-4xl sm:text-5xl md:text-6xl font-black text-white tracking-tight drop-shadow-lg leading-tight">
            {artistInfo?.name || artistName}
          </h1>

          {/* Monthly Listeners Counter */}
          <p className="text-sm md:text-base font-medium text-white/85 drop-shadow-xs pt-1">
            <span className="font-bold text-white">{monthlyListeners}</span> monthly listeners
          </p>
        </div>
      </div>

      {/* 2. Action Control Bar (Play, Shuffle, Follow, 3-Dots Menu) */}
      <div className="py-2 flex items-center gap-4 md:gap-5 border-b border-border/40 pb-6">
        {/* Round Play Button - AuraVibe Primary Color */}
        <button
          onClick={() => handlePlayArtist(false)}
          className="w-14 h-14 rounded-full bg-primary text-primary-foreground hover:scale-105 active:scale-95 flex items-center justify-center shadow-[0_8px_24px_rgba(255,51,102,0.45)] transition-all cursor-pointer"
          aria-label={isCurrentArtistPlaying ? "Pause" : "Play"}
          data-testid="artist-play-all"
        >
          {isCurrentArtistPlaying ? (
            <Pause size={24} className="fill-current" />
          ) : (
            <Play size={24} className="fill-current ml-0.5" />
          )}
        </button>

        {/* Shuffle Button */}
        <button
          onClick={() => handlePlayArtist(true)}
          className="w-10 h-10 rounded-full border border-border/80 bg-card/60 hover:bg-card text-muted-foreground hover:text-foreground flex items-center justify-center transition-all cursor-pointer hover:scale-105"
          aria-label="Shuffle play"
        >
          <Shuffle size={18} />
        </button>

        {/* Follow / Following Button */}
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

        {/* 3-Dots More Options Dropdown */}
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
                onClick={() => { handlePlayArtist(true); setMenuOpen(false); }}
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

      {/* 3. Popular / Filtered Tracks Section */}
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
              <div key={i} className="flex items-center gap-4 p-2 rounded-xl bg-card/20 border border-border/30">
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
            <p className="text-xs text-muted-foreground/80 mt-1">Try checking the spelling or searching another song title.</p>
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
      </div>
    </div>
  );
}
