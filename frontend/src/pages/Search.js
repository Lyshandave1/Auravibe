import { useEffect, useState, useRef, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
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

const CATEGORIES = [
  { name: "Apple Music Radio", image: "https://images.unsplash.com/photo-1516280440614-37939bbacd81?auto=format&fit=crop&w=900&q=80" },
  { name: "Pop", image: "https://images.unsplash.com/photo-1524504388940-b1c1722653e1?auto=format&fit=crop&w=900&q=80" },
  { name: "Original Pilipino Music", image: "https://images.unsplash.com/photo-1501386761578-eac5c94b800a?auto=format&fit=crop&w=900&q=80" },
  { name: "Alternative", image: "https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?auto=format&fit=crop&w=900&q=80" },
  { name: "Hip-Hop/Rap", image: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=900&q=80" },
  { name: "R&B", image: "https://images.unsplash.com/photo-1525201548942-d8732f6617a0?auto=format&fit=crop&w=900&q=80" },
  { name: "Rock", image: "https://images.unsplash.com/photo-1507838153414-b4b713384a76?auto=format&fit=crop&w=900&q=80" },
  { name: "Film, TV & Stage", image: "https://images.unsplash.com/photo-1492684223066-81342ee5ff30?auto=format&fit=crop&w=900&q=80" },
  { name: "Charts", image: "https://images.unsplash.com/photo-1511379938547-c1f69419868d?auto=format&fit=crop&w=900&q=80" },
  { name: "Sing", image: "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=900&q=80" },
  { name: "Spatial Audio", image: "https://images.unsplash.com/photo-1516280440614-37939bbacd81?auto=format&fit=crop&w=900&q=80" },
  { name: "Apple Music Live", image: "https://images.unsplash.com/photo-1501386761578-eac5c94b800a?auto=format&fit=crop&w=900&q=80" },
  { name: "Love", image: "https://images.unsplash.com/photo-1524504388940-b1c1722653e1?auto=format&fit=crop&w=900&q=80" },
  { name: "Party", image: "https://images.unsplash.com/photo-1493225457124-a3eb161ffa5f?auto=format&fit=crop&w=900&q=80" },
  { name: "Chill & Acoustic", image: "https://images.unsplash.com/photo-1510915361894-db8b60106cb1?auto=format&fit=crop&w=900&q=80" },
  { name: "EDM & Dance", image: "https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&w=900&q=80" },
  { name: "K-Pop", image: "https://images.unsplash.com/photo-1534447677768-be436bb09401?auto=format&fit=crop&w=900&q=80" },
  { name: "Indie Hits", image: "https://images.unsplash.com/photo-1465847899084-d164df4dedc6?auto=format&fit=crop&w=900&q=80" },
  { name: "Jazz & Blues", image: "https://images.unsplash.com/photo-1511192336575-5a79af67a629?auto=format&fit=crop&w=900&q=80" },
  { name: "Workout & Energy", image: "https://images.unsplash.com/photo-1517838277536-f5f99be501cd?auto=format&fit=crop&w=900&q=80" },
];

const loadCachedCategoryImages = () => {
  try {
    return JSON.parse(localStorage.getItem("av_category_images") || "{}");
  } catch {
    return {};
  }
};

let memoryCategoryCache = loadCachedCategoryImages();

export default function Search() {
  const { user } = useAuth();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  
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
  const [categoryImages, setCategoryImages] = useState(memoryCategoryCache);
  const { playCollection } = usePlayer();
  const { t } = useLanguage();
  const debounceRef = useRef(null);
  const inputRef = useRef(null);
  const [urlParams] = useSearchParams();

  useEffect(() => {
    const q = urlParams.get("q");
    if (q) setQuery(q);
  }, [urlParams]);

  // Load and cache album art for each category
  useEffect(() => {
    // If all categories already cached in memory, no need to re-fetch
    const hasAllCategories = CATEGORIES.every((c) => memoryCategoryCache[c.name]);
    if (hasAllCategories) {
      setCategoryImages(memoryCategoryCache);
      return;
    }

    const loadCategoryImages = async () => {
      const images = { ...memoryCategoryCache };
      const missingCategories = CATEGORIES.filter((c) => !images[c.name]);

      const promises = missingCategories.map(async (category) => {
        try {
          const res = await api.get("/music/search", { params: { q: category.name } });
          if (res.data.songs && res.data.songs.length > 0) {
            const firstSong = res.data.songs[0];
            images[category.name] = firstSong.coverUrl || category.image;
          } else {
            images[category.name] = category.image;
          }
        } catch (err) {
          images[category.name] = category.image;
        }
      });

      await Promise.all(promises);
      memoryCategoryCache = images;
      try {
        localStorage.setItem("av_category_images", JSON.stringify(images));
      } catch (e) {}
      setCategoryImages(images);
    };

    loadCategoryImages();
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
    if (!term.trim()) { setResults(null); setSearched(false); setLoading(false); return; }
    setLoading(true);
    setSearched(true);
    try {
      const res = await api.get("/music/search", { params: { q: term } });
      setResults(res.data);
    } catch { 
      setResults({ songs: [], artists: [], albums: [] }); 
    } finally { 
      setLoading(false); 
    }
  }, []);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!query.trim()) { setResults(null); setSearched(false); return; }
    debounceRef.current = setTimeout(() => runSearch(query), 350);
    return () => clearTimeout(debounceRef.current);
  }, [query, runSearch]);

  const submit = (term, image = null) => {
    const termStr = typeof term === "string" ? term : term.term;
    setQuery(termStr);
    saveRecent(termStr, image || (typeof term === "object" ? term.image : null));
    runSearch(termStr);
    inputRef.current?.blur();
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
      <div className="sticky top-0 z-20 -mx-5 md:-mx-8 px-5 md:px-8 py-3 bg-background/80 backdrop-blur-xl mb-4">
        <div className="w-full">
          <div className="relative w-full max-w-[920px] mx-auto">
            <SearchIcon size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              ref={inputRef}
              value={query}
              onFocus={() => setIsSearchFocused(true)}
              onBlur={() => setIsSearchFocused(false)}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && query.trim() && submit(query.trim())}
              placeholder="Search"
              data-testid="search-input"
              className={`w-full h-12 rounded-full border bg-transparent text-foreground placeholder:text-muted-foreground focus:outline-none pl-11 pr-11 text-base shadow-sm transition-colors ${query || isSearchFocused ? "border-[#ff4d5f]" : "border-border"}`}
            />
            {query && (
              <button onClick={() => { setQuery(""); setResults(null); setSearched(false); inputRef.current?.focus(); }}
                data-testid="search-clear" className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label="Clear">
                <X size={18} />
              </button>
            )}
          </div>
        </div>
      </div>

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
                    : (categoryImages[term] || RECENT_SEARCH_ARTS[index % RECENT_SEARCH_ARTS.length]);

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

          <h2 className="font-display text-[1.5rem] font-bold tracking-[-0.04em] mb-5">{t("browse_categories", "Browse Categories")}</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3 md:gap-4 w-full">
            {CATEGORIES.map((c) => (
              <button key={c.name} onClick={() => submit(c.name)} data-testid={`category-${c.name.toLowerCase()}`}
                className="group relative h-36 md:h-40 rounded-2xl overflow-hidden border border-black/5 bg-[#f3f3f3] text-left shadow-sm hover:scale-[1.01] transition-transform">
                <img src={categoryImages[c.name] || c.image} alt={c.name} className="absolute inset-0 w-full h-full object-cover" />
                <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/20 to-transparent" />
                <div className="absolute inset-x-0 bottom-0 p-3 text-white">
                  <span className="font-display text-lg font-bold drop-shadow-sm">{c.name}</span>
                </div>
              </button>
            ))}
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
                  onClick={() => submit(a.name, a.picture)}
                />
              ))}
            </Rail>
          )}
          {results.songs?.length > 0 && (
            <section>
              <h2 className="font-display text-xl font-bold mb-4">Songs</h2>
              <SongList songs={results.songs} testid="search-songs" />
            </section>
          )}
        </div>
      )}
    </div>
  );
}
