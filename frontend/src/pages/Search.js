import { useEffect, useState, useRef, useCallback } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { usePlayer } from "@/context/PlayerContext";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { AlbumCard } from "@/components/cards/AlbumCard";
import { ArtistCard } from "@/components/cards/ArtistCard";
import { SongList } from "@/components/SongList";
import { Rail } from "@/components/Rail";
import { Search as SearchIcon, X, Clock, Loader2, SearchX } from "lucide-react";

const RECENT_SEARCH_ARTS = [
  "https://images.unsplash.com/photo-1516280440614-37939bbacd81?auto=format&fit=crop&w=600&q=80",
  "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=600&q=80",
  "https://images.unsplash.com/photo-1524504388940-b1c1722653e1?auto=format&fit=crop&w=600&q=80",
  "https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?auto=format&fit=crop&w=600&q=80",
  "https://images.unsplash.com/photo-1501386761578-eac5c94b800a?auto=format&fit=crop&w=600&q=80",
  "https://images.unsplash.com/photo-1525201548942-d8732f6617a0?auto=format&fit=crop&w=600&q=80",
];

const DEFAULT_CATEGORIES = [
  { name: "Apple Music Radio", color: "from-rose-600 via-red-600 to-amber-600" },
  { name: "Pop", color: "from-pink-500 via-rose-500 to-purple-600" },
  { name: "Original Pilipino Music", color: "from-amber-500 via-orange-600 to-red-600" },
  { name: "Alternative", color: "from-emerald-600 via-teal-600 to-cyan-700" },
  { name: "Hip-Hop/Rap", color: "from-orange-600 via-red-700 to-rose-900" },
  { name: "R&B", color: "from-purple-600 via-indigo-700 to-blue-800" },
  { name: "Rock", color: "from-red-700 via-stone-800 to-zinc-900" },
  { name: "Film, TV & Stage", color: "from-blue-600 via-indigo-800 to-violet-950" },
  { name: "Charts", color: "from-cyan-600 via-blue-700 to-indigo-800" },
  { name: "Sing", color: "from-yellow-500 via-amber-600 to-red-600" },
  { name: "Spatial Audio", color: "from-slate-700 via-zinc-800 to-stone-900" },
  { name: "Apple Music Live", color: "from-violet-600 via-purple-700 to-fuchsia-800" },
  { name: "Love", color: "from-rose-500 via-pink-600 to-red-700" },
  { name: "Party", color: "from-fuchsia-600 via-pink-600 to-orange-500" },
  { name: "Chill & Acoustic", color: "from-teal-600 via-emerald-700 to-green-800" },
  { name: "EDM & Dance", color: "from-cyan-500 via-blue-600 to-purple-700" },
  { name: "K-Pop", color: "from-pink-600 via-fuchsia-600 to-purple-700" },
  { name: "Indie Hits", color: "from-amber-600 via-yellow-600 to-lime-700" },
  { name: "Jazz & Blues", color: "from-amber-800 via-orange-900 to-zinc-900" },
  { name: "Workout & Energy", color: "from-red-600 via-orange-600 to-amber-700" },
  { name: "Country", color: "from-amber-700 via-yellow-800 to-orange-900" },
  { name: "Latin", color: "from-red-500 via-orange-500 to-yellow-500" },
  { name: "Classical", color: "from-slate-600 via-gray-700 to-zinc-800" },
  { name: "Reggae & Dancehall", color: "from-green-600 via-yellow-500 to-red-600" },
  { name: "Metal", color: "from-zinc-800 via-neutral-900 to-black" },
  { name: "Anime & Soundtrack", color: "from-indigo-500 via-violet-600 to-pink-600" },
  { name: "Gospel & Christian", color: "from-sky-500 via-blue-600 to-indigo-700" },
  { name: "Acoustic Covers", color: "from-stone-500 via-amber-600 to-orange-700" },
  { name: "Lo-Fi & Study", color: "from-violet-700 via-purple-800 to-indigo-900" },
  { name: "Throwback Hits", color: "from-orange-500 via-rose-600 to-purple-700" },
];

const loadDiscoveredCategoryArts = () => {
  try {
    return JSON.parse(localStorage.getItem("av_discovered_category_arts") || "{}");
  } catch {
    return {};
  }
};

let discoveredCategoryArts = loadDiscoveredCategoryArts();
const searchMemoryCache = new Map();

export default function Search() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [urlParams, setUrlParams] = useSearchParams();
  const initialQuery = urlParams.get("q") || "";
  const initialCached = searchMemoryCache.get(initialQuery.toLowerCase().trim());

  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState(initialCached || null);
  const [loading, setLoading] = useState(Boolean(initialQuery && !initialCached));
  const [searched, setSearched] = useState(Boolean(initialQuery));
  const [categoryArts, setCategoryArts] = useState(discoveredCategoryArts);
  
  const getHistoryKey = useCallback(() => {
    return user?.user_id ? `av_search_history_${user.user_id}` : "av_search_history_guest";
  }, [user]);

  const [recent, setRecent] = useState(() => {
    try {
      const key = user?.user_id ? `av_search_history_${user.user_id}` : "av_search_history_guest";
      return JSON.parse(localStorage.getItem(key) || "[]");
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      const key = user?.user_id ? `av_search_history_${user.user_id}` : "av_search_history_guest";
      setRecent(JSON.parse(localStorage.getItem(key) || "[]"));
    } catch {
      setRecent([]);
    }
  }, [user]);

  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const { playCollection } = usePlayer();
  const { t } = useLanguage();
  const currentSearchTermRef = useRef("");
  const inputRef = useRef(null);

  // Automatically update category top artist & cover whenever a category search is executed
  const registerCategoryTopArtist = useCallback((categoryName, searchData) => {
    if (!categoryName || !searchData) return;
    const topArtist = searchData.artists?.[0];
    const topSong = searchData.songs?.[0];
    const coverUrl = topArtist?.image || topSong?.coverUrl;
    const artistName = topArtist?.name || topSong?.artist;

    if (coverUrl && artistName) {
      discoveredCategoryArts[categoryName] = {
        coverUrl,
        topArtist: artistName,
      };
      try {
        localStorage.setItem("av_discovered_category_arts", JSON.stringify(discoveredCategoryArts));
      } catch {}
      setCategoryArts({ ...discoveredCategoryArts });
    }
  }, []);

  // Pre-load category covers from backend (single fast cached call)
  useEffect(() => {
    let mounted = true;
    api.get("/music/categories")
      .then((res) => {
        if (!mounted || !Array.isArray(res.data)) return;
        const arts = { ...discoveredCategoryArts };
        for (const cat of res.data) {
          if (cat.coverUrl && cat.name) {
            arts[cat.name] = { coverUrl: cat.coverUrl, topArtist: cat.topArtist || "" };
          }
        }
        discoveredCategoryArts = arts;
        try { localStorage.setItem("av_discovered_category_arts", JSON.stringify(arts)); } catch {}
        setCategoryArts(arts);
      })
      .catch(() => {});
    return () => { mounted = false; };
  }, []);

  const saveRecent = useCallback((term, image = null) => {
    if (!term || !term.trim()) return;
    setRecent((prev) => {
      const termStr = typeof term === "string" ? term.trim() : term.term?.trim();
      if (!termStr || termStr.length < 2) return prev;
      const existing = prev.find((item) => (typeof item === "string" ? item : item.term).toLowerCase() === termStr.toLowerCase());
      const resolvedImg = image || (typeof term === "object" ? term.image : null) || (existing && typeof existing === "object" ? existing.image : null);
      
      const newItem = { term: termStr, image: resolvedImg };
      const next = [newItem, ...prev.filter((item) => (typeof item === "string" ? item : item.term).toLowerCase() !== termStr.toLowerCase())].slice(0, 8);
      try { localStorage.setItem(getHistoryKey(), JSON.stringify(next)); } catch {}
      return next;
    });
  }, [getHistoryKey]);

  const runSearch = useCallback(async (term) => {
    const cleanTerm = term ? term.trim() : "";
    const cacheKey = cleanTerm.toLowerCase();
    currentSearchTermRef.current = cacheKey;

    if (!cleanTerm) {
      setResults(null);
      setSearched(false);
      setLoading(false);
      return;
    }

    const existing = searchMemoryCache.get(cacheKey);
    if (existing) {
      setResults(existing);
      setSearched(true);
      setLoading(false);
      return;
    }

    setLoading(true);
    setSearched(true);
    try {
      const res = await api.get("/music/search", { params: { q: cleanTerm } });
      // Only commit results if this is still the active search query
      if (currentSearchTermRef.current === cacheKey) {
        searchMemoryCache.set(cacheKey, res.data);
        setResults(res.data);
        // Auto-register top artist for matching category
        const matchedCategory = DEFAULT_CATEGORIES.find((c) => c.name.toLowerCase() === cleanTerm.toLowerCase());
        if (matchedCategory) {
          registerCategoryTopArtist(matchedCategory.name, res.data);
        }
      }
    } catch { 
      if (currentSearchTermRef.current === cacheKey) {
        setResults({ songs: [], artists: [], albums: [] }); 
      }
    } finally { 
      if (currentSearchTermRef.current === cacheKey) {
        setLoading(false); 
      }
    }
  }, [registerCategoryTopArtist]);

  // Single source of truth for search: URL search param
  useEffect(() => {
    const q = (urlParams.get("q") || "").trim();
    setQuery(q);
    runSearch(q);
  }, [urlParams, runSearch]);

  const submit = (term, image = null) => {
    const termStr = typeof term === "string" ? term : term.term;
    setQuery(termStr);
    setUrlParams({ q: termStr });
    saveRecent(termStr, image || (typeof term === "object" ? term.image : null));
  };

  const clearRecent = () => { 
    setRecent([]); 
    try { localStorage.removeItem(getHistoryKey()); } catch {}
  };
  const removeRecent = (termToRemove) => {
    const termStr = typeof termToRemove === "string" ? termToRemove : termToRemove.term;
    setRecent((prev) => {
      const next = prev.filter((item) => (typeof item === "string" ? item : item.term).toLowerCase() !== termStr.toLowerCase());
      try { localStorage.setItem(getHistoryKey(), JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const hasResults = results && (results.songs?.length > 0 || results.artists?.length > 0);

  return (
    <div data-testid="search-page" className="w-full">
      {/* Default state */}
      {!searched && (
        <div className="animate-fade-in">
          {recent.length > 0 && (
            <div className="mb-10">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-[1.5rem] font-bold tracking-[-0.04em]">{t("recently_searched", "Recently Searched")}</h2>
                <button onClick={clearRecent} data-testid="search-clear-history" className="text-sm font-medium text-[#ff4d5f] hover:text-[#ff2d4a] transition-colors">{t("clear", "Clear")}</button>
              </div>
              <div className="flex flex-wrap gap-2">
                {recent.map((item, index) => {
                  const term = typeof item === "string" ? item : item.term;
                  const image = (typeof item === "object" && item.image) 
                    ? item.image 
                    : (categoryArts[term]?.coverUrl || RECENT_SEARCH_ARTS[index % RECENT_SEARCH_ARTS.length]);

                  return (
                    <div key={term} className="group flex items-center gap-2 bg-secondary/80 hover:bg-secondary text-foreground rounded-lg p-1 pr-2 shadow-sm border border-border/50 transition-colors" data-testid={`recent-search-${term}`}>
                      <img src={image} alt={term} className="h-7 w-7 rounded object-cover bg-muted shrink-0" />
                      <button onClick={() => submit(item, image)} className="flex items-center justify-between gap-1.5 max-w-[130px] md:max-w-[150px] text-left">
                        <span className="text-xs font-medium truncate">{term}</span>
                      </button>
                      <button onClick={() => removeRecent(item)} className="text-muted-foreground hover:text-foreground transition-colors ml-0.5" aria-label="Remove"><X size={11} /></button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <h2 className="font-display text-[1.5rem] font-bold tracking-[-0.04em] mb-5">{t("categories", "Categories")}</h2>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-3 md:gap-4 w-full">
            {DEFAULT_CATEGORIES.map((c) => {
              const artData = categoryArts[c.name];
              const coverSrc = artData?.coverUrl;
              const topArtist = artData?.topArtist;

              return (
                <button
                  key={c.name}
                  onClick={() => submit(c.name, coverSrc)}
                  data-testid={`category-${c.name.toLowerCase()}`}
                  className={`group relative h-28 sm:h-36 md:h-40 rounded-xl sm:rounded-2xl overflow-hidden text-left shadow-sm hover:scale-[1.02] active:scale-[0.98] transition-all bg-gradient-to-br ${c.color || "from-neutral-800 to-zinc-900"}`}
                >
                  {/* Dynamic Top Song / Artist Artwork Overlay */}
                  {coverSrc && (
                    <img
                      src={coverSrc}
                      alt={c.name}
                      onError={(e) => { e.currentTarget.style.display = "none"; }}
                      className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                  )}
                  {/* Dark overlay for clean typography readability */}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-black/10" />
                  <div className="absolute inset-x-0 bottom-0 p-2.5 sm:p-3.5 text-white z-10">
                    <span className="font-display text-sm sm:text-base md:text-lg font-bold drop-shadow-md tracking-tight leading-tight line-clamp-2 block">
                      {c.name}
                    </span>
                    {topArtist && (
                      <span className="text-[10px] sm:text-[11px] text-white/80 line-clamp-1 mt-0.5 drop-shadow-xs font-medium">
                        {topArtist}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Loading state only when no previous results exist */}
      {searched && loading && !results && (
        <div className="flex items-center justify-center py-24" data-testid="search-loading">
          <Loader2 className="animate-spin text-primary" size={30} />
        </div>
      )}

      {/* No results */}
      {searched && !loading && !hasResults && (
        <div className="flex flex-col items-center justify-center py-24 text-center" data-testid="search-no-results">
          <SearchX size={44} className="text-muted-foreground mb-3" />
          <p className="font-display text-lg font-semibold">No results for "{query}"</p>
          <p className="text-muted-foreground mt-1">Try a different search term.</p>
        </div>
      )}

      {/* Results */}
      {searched && hasResults && (
        <div className={`space-y-10 transition-opacity duration-200 ${loading ? "opacity-60" : "opacity-100"}`}>
          {results.artists?.length > 0 && (
            <Rail title="Artists" testid="search-artists">
              {results.artists.map((a, i) => (
                <ArtistCard
                  key={a.name}
                  artist={a}
                  testid={`search-artist-${i}`}
                  onClick={() => {
                    saveRecent(a.name, a.image || a.coverUrl);
                    navigate(`/artist/${encodeURIComponent(a.name)}`);
                  }}
                />
              ))}
            </Rail>
          )}
          {results.songs?.length > 0 && (
            <section>
              <h2 className="font-display text-xl font-bold mb-4">Songs</h2>
              <SongList songs={results.songs} testid="search-songs" onSongClick={(song) => saveRecent(song.title || song.artist, song.coverUrl)} />
            </section>
          )}
        </div>
      )}
    </div>
  );
}
