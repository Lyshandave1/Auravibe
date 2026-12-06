import { useState, useRef, useEffect } from "react";
import { useNavigate, useSearchParams, useLocation } from "react-router-dom";
import { Search as SearchIcon, X } from "lucide-react";

export function HeaderSearch() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  
  const isArtistProfile = location.pathname.startsWith("/artist/");
  const isSectionView = location.pathname.startsWith("/section/");
  
  const currentArtistName = isArtistProfile 
    ? decodeURIComponent(location.pathname.replace("/artist/", "").split("/")[0] || "")
    : "";

  const [query, setQuery] = useState(() => {
    if (isArtistProfile || isSectionView) {
      return searchParams.get("filter") || "";
    }
    return searchParams.get("q") || "";
  });

  const [isFocused, setIsFocused] = useState(false);
  const inputRef = useRef(null);

  // Debounced navigation timer
  const debounceTimerRef = useRef(null);

  // Sync input value with URL query param if changed externally or on route switch
  useEffect(() => {
    if (isArtistProfile || isSectionView) {
      setQuery(searchParams.get("filter") || "");
    } else if (location.pathname === "/search") {
      setQuery(searchParams.get("q") || "");
    } else {
      setQuery("");
    }
  }, [searchParams, location.pathname, isArtistProfile, isSectionView]);

  // Clean up timer on unmount
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, []);

  // Ctrl+K keyboard shortcut handler
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const handleChange = (e) => {
    const val = e.target.value;
    setQuery(val);

    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);

    if (isArtistProfile || isSectionView) {
      // Instant in-page song filtering
      if (val.trim()) {
        navigate(`${location.pathname}?filter=${encodeURIComponent(val.trim())}`, { replace: true });
      } else {
        navigate(location.pathname, { replace: true });
      }
    } else if (location.pathname === "/search") {
      debounceTimerRef.current = setTimeout(() => {
        if (val.trim()) {
          navigate(`/search?q=${encodeURIComponent(val.trim())}`, { replace: true });
        } else {
          navigate("/search", { replace: true });
        }
      }, 150);
    } else {
      // Typing from any other page (e.g. Home, Library)
      if (val.trim()) {
        debounceTimerRef.current = setTimeout(() => {
          navigate(`/search?q=${encodeURIComponent(val.trim())}`);
        }, 150);
      }
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    if (query.trim()) {
      navigate(`/search?q=${encodeURIComponent(query.trim())}`);
      inputRef.current?.blur();
    } else if (location.pathname === "/search") {
      navigate("/search", { replace: true });
    } else if (isArtistProfile || isSectionView) {
      inputRef.current?.blur();
    }
  };

  const handleClear = () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    setQuery("");
    if (isArtistProfile || isSectionView) {
      navigate(location.pathname, { replace: true });
    } else if (location.pathname === "/search") {
      navigate("/search", { replace: true });
    }
    inputRef.current?.focus();
  };

  const placeholderText = isArtistProfile && currentArtistName
    ? `Search songs by ${currentArtistName}...`
    : isSectionView
    ? "Filter songs in this list or press Enter to search all..."
    : "Search songs, artists, albums, or playlists...";

  return (
    <form onSubmit={handleSubmit} className="relative w-full max-w-xl group">
      <SearchIcon
        size={17}
        className={`absolute left-4 top-1/2 -translate-y-1/2 transition-colors ${
          isFocused ? "text-primary" : "text-muted-foreground"
        }`}
      />
      <input
        ref={inputRef}
        type="text"
        value={query}
        onChange={handleChange}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        placeholder={placeholderText}
        className={`w-full h-11 pl-11 pr-11 rounded-full text-sm bg-black/[0.05] dark:bg-white/[0.07] border text-foreground placeholder:text-muted-foreground/80 focus:outline-none transition-all ${
          isFocused
            ? "border-primary/80 bg-black/[0.07] dark:bg-white/[0.1] shadow-[0_0_15px_rgba(255,51,102,0.15)]"
            : "border-black/10 dark:border-white/10 hover:border-black/20 dark:hover:border-white/20"
        }`}
      />

      {query && (
        <div className="absolute right-3.5 top-1/2 -translate-y-1/2 flex items-center">
          <button
            type="button"
            onClick={handleClear}
            className="p-1 rounded-full text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            aria-label="Clear search"
          >
            <X size={16} />
          </button>
        </div>
      )}
    </form>
  );
}
