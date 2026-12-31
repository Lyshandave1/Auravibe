import React, { useState, useRef, useEffect } from "react";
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

  const [query, setQuery] = useState<string>(() => {
    if (isArtistProfile || isSectionView) {
      return searchParams.get("filter") || "";
    }
    return searchParams.get("q") || "";
  });

  const [isFocused, setIsFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isFocusedRef = useRef(false);
  const isComposingRef = useRef(false);
  const lastKeystrokeAtRef = useRef(0);
  const lastPathnameRef = useRef(location.pathname);
  const lastDispatchedParamRef = useRef<string | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const pathnameChanged = lastPathnameRef.current !== location.pathname;
    lastPathnameRef.current = location.pathname;

    if (!isArtistProfile && !isSectionView && location.pathname !== "/search") {
      lastDispatchedParamRef.current = null;
      setQuery("");
      return;
    }

    const urlVal =
      isArtistProfile || isSectionView
        ? searchParams.get("filter") || ""
        : searchParams.get("q") || "";

    // Ignore URL updates triggered by our own debounced keystrokes so typing "naha" NEVER snaps back to "nah"
    if (lastDispatchedParamRef.current !== null && urlVal === lastDispatchedParamRef.current) {
      lastDispatchedParamRef.current = null;
      return;
    }

    // Never overwrite the live input while the user is actively typing or IME-composing on the same route
    const activelyTyping =
      !pathnameChanged &&
      (isComposingRef.current ||
        (isFocusedRef.current && Date.now() - lastKeystrokeAtRef.current < 850));
    if (activelyTyping) {
      return;
    }

    setQuery(urlVal);
  }, [searchParams, location.pathname, isArtistProfile, isSectionView]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const scheduleUrlSync = (rawVal: string) => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    const trimmed = rawVal.trim();

    if (isArtistProfile || isSectionView) {
      debounceTimerRef.current = setTimeout(() => {
        lastDispatchedParamRef.current = trimmed;
        if (trimmed) {
          navigate(`${location.pathname}?filter=${encodeURIComponent(trimmed)}`, {
            replace: true,
          });
        } else {
          navigate(location.pathname, { replace: true });
        }
      }, 140);
      return;
    }

    if (location.pathname === "/search") {
      debounceTimerRef.current = setTimeout(() => {
        const currentUrlQ =
          typeof window !== "undefined"
            ? (new URLSearchParams(window.location.search).get("q") || "").trim()
            : "";
        if (trimmed === currentUrlQ) return;

        lastDispatchedParamRef.current = trimmed;
        if (trimmed) {
          // Push 1 history entry when leaving Categories (/search -> /search?q=...), then replace while refining
          const shouldReplace = Boolean(currentUrlQ);
          navigate(`/search?q=${encodeURIComponent(trimmed)}`, { replace: shouldReplace });
        } else {
          navigate("/search", { replace: true });
        }
      }, 220);
      return;
    }

    if (trimmed) {
      debounceTimerRef.current = setTimeout(() => {
        lastDispatchedParamRef.current = trimmed;
        navigate(`/search?q=${encodeURIComponent(trimmed)}`);
      }, 220);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    lastKeystrokeAtRef.current = Date.now();
    setQuery(val);

    if (isComposingRef.current) return;
    scheduleUrlSync(val);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    const trimmed = query.trim();
    if (trimmed) {
      const currentUrlQ =
        location.pathname === "/search" && typeof window !== "undefined"
          ? (new URLSearchParams(window.location.search).get("q") || "").trim()
          : "";
      lastDispatchedParamRef.current = trimmed;
      navigate(`/search?q=${encodeURIComponent(trimmed)}`, {
        replace: location.pathname === "/search" && Boolean(currentUrlQ),
      });
      inputRef.current?.blur();
    } else if (location.pathname === "/search") {
      lastDispatchedParamRef.current = "";
      navigate("/search", { replace: true });
    } else if (isArtistProfile || isSectionView) {
      inputRef.current?.blur();
    }
  };

  const handleClear = () => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    isComposingRef.current = false;
    lastKeystrokeAtRef.current = 0;
    lastDispatchedParamRef.current = "";
    setQuery("");
    if (isArtistProfile || isSectionView) {
      navigate(location.pathname, { replace: true });
    } else if (location.pathname === "/search") {
      navigate("/search", { replace: true });
    }
    inputRef.current?.focus();
  };

  const placeholderText =
    isArtistProfile && currentArtistName
      ? `Filter ${currentArtistName}'s songs, or press Enter to search all...`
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
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        value={query}
        onChange={handleChange}
        onCompositionStart={() => {
          isComposingRef.current = true;
        }}
        onCompositionEnd={(e) => {
          isComposingRef.current = false;
          lastKeystrokeAtRef.current = Date.now();
          scheduleUrlSync(e.currentTarget.value);
        }}
        onFocus={() => {
          isFocusedRef.current = true;
          setIsFocused(true);
        }}
        onBlur={() => {
          isFocusedRef.current = false;
          isComposingRef.current = false;
          setIsFocused(false);
        }}
        placeholder={placeholderText}
        className={`w-full h-11 pl-11 pr-11 rounded-full text-base md:text-sm font-medium bg-card/90 dark:bg-white/[0.08] border text-foreground placeholder:text-muted-foreground focus:outline-none transition-all ${
          isFocused
            ? "border-primary/80 bg-card dark:bg-white/[0.12] shadow-[0_0_15px_rgba(255,51,102,0.16)]"
            : "border-border/90 dark:border-white/15 hover:border-foreground/30 dark:hover:border-white/25"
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

export default HeaderSearch;
