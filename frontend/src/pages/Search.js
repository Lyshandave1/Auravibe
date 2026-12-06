import { useEffect, useState, useRef, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "@/lib/api";
import { usePlayer } from "@/context/PlayerContext";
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
];

const loadHistory = () => { try { return JSON.parse(localStorage.getItem("av_search_history") || "[]"); } catch { return []; } };

export default function Search() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [recent, setRecent] = useState(loadHistory);
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [categoryImages, setCategoryImages] = useState({});
  const { playCollection } = usePlayer();
  const debounceRef = useRef(null);
  const inputRef = useRef(null);
  const [urlParams] = useSearchParams();

  useEffect(() => {
    const q = urlParams.get("q");
    if (q) setQuery(q);
  }, [urlParams]);

  // Load album art from first song in each category
  useEffect(() => {
    const loadCategoryImages = async () => {
      const images = {};
      const promises = CATEGORIES.map(async (category) => {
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
      setCategoryImages(images);
    };
    loadCategoryImages();
  }, []);

  const saveRecent = useCallback((term) => {
    setRecent((prev) => {
      const next = [term, ...prev.filter((t) => t.toLowerCase() !== term.toLowerCase())].slice(0, 8);
      localStorage.setItem("av_search_history", JSON.stringify(next));
      return next;
    });
  }, []);

  const runSearch = useCallback(async (term) => {
    if (!term.trim()) { setResults(null); setSearched(false); return; }
    setLoading(true); setSearched(true);
    try {
      const res = await api.get("/music/search", { params: { q: term } });
      setResults(res.data);
    } catch { setResults({ songs: [], artists: [], albums: [] }); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!query.trim()) { setResults(null); setSearched(false); return; }
    debounceRef.current = setTimeout(() => runSearch(query), 400);
    return () => clearTimeout(debounceRef.current);
  }, [query, runSearch]);

  const submit = (term) => {
    setQuery(term);
    saveRecent(term);
    runSearch(term);
    inputRef.current?.blur();
  };

  const clearRecent = () => { setRecent([]); localStorage.removeItem("av_search_history"); };
  const removeRecent = (term) => {
    setRecent((prev) => {
      const next = prev.filter((t) => t !== term);
      localStorage.setItem("av_search_history", JSON.stringify(next));
      return next;
    });
  };

  const hasResults = results && (results.songs.length || results.artists.length);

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
                <h2 className="font-display text-[1.5rem] font-bold tracking-[-0.04em]">Recently Searched</h2>
                <button onClick={clearRecent} data-testid="search-clear-history" className="text-sm font-medium text-[#ff4d5f] hover:text-[#ff2d4a] transition-colors">Clear</button>
              </div>
              <div className="flex flex-wrap gap-3">
                {recent.slice(0, 3).map((term, index) => (
                  <div key={term} className="group flex items-center gap-3 bg-[#111111] text-white rounded-xl pl-2 pr-2 py-1.5 min-w-[200px] shadow-sm border border-white/10" data-testid={`recent-search-${term}`}>
                    <img src={RECENT_SEARCH_ARTS[index % RECENT_SEARCH_ARTS.length]} alt={term} className="h-10 w-10 rounded-lg object-cover" />
                    <button onClick={() => submit(term)} className="flex items-center justify-between gap-3 flex-1 text-left">
                      <span className="text-xs font-medium truncate">{term}</span>
                    </button>
                    <button onClick={() => removeRecent(term)} className="text-white/70 hover:text-white" aria-label="Remove"><X size={12} /></button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <h2 className="font-display text-[1.5rem] font-bold tracking-[-0.04em] mb-5">Browse Categories</h2>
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

      {/* Loading */}
      {searched && loading && (
        <div className="flex items-center justify-center py-24" data-testid="search-loading"><Loader2 className="animate-spin text-primary" size={30} /></div>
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
      {searched && !loading && hasResults && (
        <div className="animate-fade-in space-y-10">
          {results.artists.length > 0 && (
            <Rail title="Artists" testid="search-artists">
              {results.artists.map((a, i) => (
                <ArtistCard key={a.name} artist={a} testid={`search-artist-${i}`}
                  onClick={() => submit(a.name)} />
              ))}
            </Rail>
          )}
          {results.songs.length > 0 && (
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
