import { useEffect, useState, useRef, useCallback } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { ArtistCard } from "@/components/cards/ArtistCard";
import { SongList } from "@/components/SongList";
import { Rail } from "@/components/Rail";
import { X, Loader2, SearchX, Search as SearchIcon } from "lucide-react";
import { Song, Artist, Album } from "@/types";

interface CategoryItem {
  id?: string;
  name: string;
  color?: string;
  coverUrl?: string;
  topArtist?: string;
  description?: string;
  order?: number;
}

const loadDiscoveredCategoryArts = (): Record<string, { coverUrl: string; topArtist: string }> => {
  try {
    const raw = JSON.parse(localStorage.getItem("av_discovered_category_arts") || "{}");
    const cleaned: Record<string, { coverUrl: string; topArtist: string }> = {};
    for (const [k, v] of Object.entries(raw as Record<string, any>)) {
      if (v?.coverUrl && !v.coverUrl.includes("unsplash.com") && v.topArtist !== "Manuel Turizo") {
        cleaned[k] = v;
      }
    }
    return cleaned;
  } catch {
    return {};
  }
};

let discoveredCategoryArts = loadDiscoveredCategoryArts();
const searchMemoryCache = new Map<string, SearchResults>();

const deduplicateClientSongs = (songs: Song[] = []): Song[] => {
  const seen = new Set<string>();
  const unique: Song[] = [];
  for (const s of songs) {
    if (!s?.title) continue;
    const normTitle = s.title
      .toLowerCase()
      .replace(
        /\s*[\(\[](?:feat\.?|featuring|ft\.?|with|remastered|remaster|live|mono|stereo|anniversary|deluxe|version|ver\.?|edit|bonus|original|ost|soundtrack|from\s+|radio|mix|collection|greatest hits|acoustic|explicit|clean).*?[\)\]]/gi,
        ""
      )
      .replace(/[\s\-_.,!?'"()[\]{}:;/\\~`@#$%^&*+=<>|’‘“”]/g, "");
    const primaryArtist = (s.artist || "")
      .toLowerCase()
      .split(/,\s*|\s+(?:&|\/|\+|\bfeat\b\.?|\bfeaturing\b|\bft\b\.?|\bwith\b|\bx\b|\band\b)\s+/i)[0]
      .replace(/[\s\-_.'’`]/g, "");
    const key = `${normTitle}::${primaryArtist}`;
    if (!normTitle || seen.has(key)) continue;
    seen.add(key);
    unique.push(s);
  }
  return unique;
};

interface SearchResults {
  songs: Song[];
  artists: Artist[];
  albums?: Album[];
}

type RecentItem = string | { term: string; image?: string | null };

export default function Search() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [urlParams, setUrlParams] = useSearchParams();
  const initialQuery = urlParams.get("q") || "";
  const initialCached = searchMemoryCache.get(initialQuery.toLowerCase().trim());

  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<SearchResults | null>(initialCached || null);
  const [loading, setLoading] = useState(Boolean(initialQuery && !initialCached));
  const [searched, setSearched] = useState(Boolean(initialQuery));
  const [categoryArts, setCategoryArts] = useState(discoveredCategoryArts);

  const getHistoryKey = useCallback(() => {
    return user?.user_id ? `av_search_history_${user.user_id}` : "av_search_history_guest";
  }, [user]);

  const [recent, setRecent] = useState<RecentItem[]>(() => {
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

  const { t } = useLanguage();
  const currentSearchTermRef = useRef("");

  const [dbCategories, setDbCategories] = useState<CategoryItem[]>(() => {
    try {
      const saved = localStorage.getItem("av_categories");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return [];
  });
  const dbCategoriesRef = useRef(dbCategories);
  dbCategoriesRef.current = dbCategories;
  const [loadingCategories, setLoadingCategories] = useState(() => {
    try {
      const saved = localStorage.getItem("av_categories");
      return !saved || JSON.parse(saved).length === 0;
    } catch {
      return true;
    }
  });

  useEffect(() => {
    let mounted = true;
    api
      .get("/music/categories")
      .then((res) => {
        if (!mounted || !Array.isArray(res.data) || res.data.length === 0) return;
        const validCats = res.data.filter((c: any) => c && c.name);
        setDbCategories(validCats);
        try {
          localStorage.setItem("av_categories", JSON.stringify(validCats));
        } catch {}
        const arts = { ...discoveredCategoryArts };
        for (const cat of validCats) {
          if (cat.coverUrl && !cat.coverUrl.includes("unsplash.com") && cat.name) {
            arts[cat.name] = {
              coverUrl: cat.coverUrl,
              topArtist: cat.topArtist || "",
            };
          }
        }
        discoveredCategoryArts = arts;
        try {
          localStorage.setItem("av_discovered_category_arts", JSON.stringify(arts));
        } catch {}
        setCategoryArts(arts);
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) setLoadingCategories(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const saveRecent = useCallback(
    (term: RecentItem, image: string | null = null) => {
      const termStr = typeof term === "string" ? term.trim() : term?.term?.trim();
      if (!termStr || termStr.length < 2) return;

      setRecent((prev) => {
        const existing = prev.find(
          (item) =>
            (typeof item === "string" ? item : item.term).toLowerCase() === termStr.toLowerCase()
        );
        const resolvedImg =
          image ||
          (typeof term === "object" ? term.image : null) ||
          (existing && typeof existing === "object" ? existing.image : null);

        const newItem: RecentItem = { term: termStr, image: resolvedImg };
        const next = [
          newItem,
          ...prev.filter(
            (item) =>
              (typeof item === "string" ? item : item.term).toLowerCase() !== termStr.toLowerCase()
          ),
        ].slice(0, 8);
        try {
          localStorage.setItem(getHistoryKey(), JSON.stringify(next));
        } catch {}
        return next;
      });
    },
    [getHistoryKey]
  );

  const runSearch = useCallback(
    async (term: string) => {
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
        const res = await api.get("/music/search", {
          params: { q: cleanTerm, limit: 60 },
        });
        if (currentSearchTermRef.current === cacheKey) {
          const cleanedData: SearchResults = {
            ...res.data,
            songs: deduplicateClientSongs(res.data?.songs || []),
          };
          searchMemoryCache.set(cacheKey, cleanedData);
          setResults(cleanedData);

          // Dynamic Sync: Keep category card image synchronized with the #1 search result
          if (res.data?.songs?.length > 0) {
            const topSong = res.data.songs[0];
            const topArtist = res.data.artists?.[0];
            const topCover = topSong.coverUrl || (topArtist as any)?.image;
            const topArtistName = topArtist?.name || topSong.artist;

            if (topCover) {
              setDbCategories((prev) => {
                const found = prev.find(
                  (c) => c.name.toLowerCase() === cleanTerm.toLowerCase()
                );
                if (found && (found.coverUrl !== topCover || found.topArtist !== topArtistName)) {
                  const updated = prev.map((c) =>
                    c.name.toLowerCase() === cleanTerm.toLowerCase()
                      ? { ...c, coverUrl: topCover, topArtist: topArtistName }
                      : c
                  );
                  try {
                    localStorage.setItem("av_categories", JSON.stringify(updated));
                  } catch {}
                  return updated;
                }
                return prev;
              });

              setCategoryArts((prev) => {
                const matchingCat = dbCategoriesRef.current.find(
                  (c) => c.name.toLowerCase() === cleanTerm.toLowerCase()
                );
                if (matchingCat) {
                  const next = {
                    ...prev,
                    [matchingCat.name]: {
                      coverUrl: topCover,
                      topArtist: topArtistName || "",
                    },
                  };
                  try {
                    localStorage.setItem("av_discovered_category_arts", JSON.stringify(next));
                  } catch {}
                  return next;
                }
                return prev;
              });
            }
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
    },
    []
  );

  useEffect(() => {
    const q = (urlParams.get("q") || "").trim();
    setQuery(q);
    runSearch(q);
  }, [urlParams, runSearch]);

  const submit = (term: RecentItem, image: string | null = null) => {
    const termStr = typeof term === "string" ? term : term.term;
    setQuery(termStr);
    setUrlParams({ q: termStr });
    saveRecent(termStr, image || (typeof term === "object" ? term.image : null));
  };

  const clearRecent = () => {
    setRecent([]);
    try {
      localStorage.removeItem(getHistoryKey());
    } catch {}
  };

  const removeRecent = (termToRemove: RecentItem) => {
    const termStr = typeof termToRemove === "string" ? termToRemove : termToRemove.term;
    setRecent((prev) => {
      const next = prev.filter(
        (item) =>
          (typeof item === "string" ? item : item.term).toLowerCase() !== termStr.toLowerCase()
      );
      try {
        localStorage.setItem(getHistoryKey(), JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const hasResults =
    results &&
    ((results.songs && results.songs.length > 0) ||
      (results.artists && results.artists.length > 0));

  return (
    <div data-testid="search-page" className="w-full">
      {!searched && (
        <div className="animate-fade-in">
          {recent.length > 0 && (
            <div className="mb-10">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-[1.5rem] font-bold tracking-[-0.04em]">
                  {t("recently_searched", "Recently Searched")}
                </h2>
                <button
                  onClick={clearRecent}
                  data-testid="search-clear-history"
                  className="text-sm font-medium text-[#ff4d5f] hover:text-[#ff2d4a] transition-colors cursor-pointer"
                >
                  {t("clear", "Clear")}
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {recent.map((item, index) => {
                  const term = typeof item === "string" ? item : item.term;
                  const rawImg =
                    typeof item === "object" && item.image
                      ? item.image
                      : categoryArts[term]?.coverUrl;
                  const image = rawImg && !rawImg.includes("unsplash.com") ? rawImg : undefined;

                  return (
                    <div
                      key={`${term}_${index}`}
                      className="group flex items-center gap-2 bg-secondary/80 hover:bg-secondary text-foreground rounded-lg p-1 pr-2 shadow-sm border border-border/50 transition-colors"
                      data-testid={`recent-search-${term}`}
                    >
                      {image ? (
                        <img
                          src={image}
                          alt={term}
                          className="h-7 w-7 rounded object-cover bg-muted shrink-0"
                        />
                      ) : (
                        <div className="h-7 w-7 rounded bg-muted/70 flex items-center justify-center shrink-0 text-muted-foreground">
                          <SearchIcon size={12} />
                        </div>
                      )}
                      <button
                        onClick={() => submit(item, image || null)}
                        className="flex items-center justify-between gap-1.5 max-w-[130px] md:max-w-[150px] text-left cursor-pointer"
                      >
                        <span className="text-xs font-medium truncate">{term}</span>
                      </button>
                      <button
                        onClick={() => removeRecent(item)}
                        className="text-muted-foreground hover:text-foreground transition-colors ml-0.5 cursor-pointer"
                        aria-label="Remove"
                      >
                        <X size={11} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <h2 className="font-display text-[1.5rem] font-bold tracking-[-0.04em] mb-5">
            {t("categories", "Categories")}
          </h2>
          {loadingCategories && dbCategories.length === 0 ? (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-3 md:gap-4 w-full">
              {Array.from({ length: 15 }).map((_, i) => (
                <div
                  key={i}
                  className="h-28 sm:h-36 md:h-40 rounded-xl sm:rounded-2xl bg-card/40 border border-border/40 animate-pulse"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-3 md:gap-4 w-full">
              {dbCategories.map((c) => {
                const artData = categoryArts[c.name];
                const rawCover = c.coverUrl || artData?.coverUrl;
                const coverSrc =
                  rawCover && !rawCover.includes("unsplash.com") ? rawCover : undefined;

                return (
                  <button
                    key={c.name}
                    onClick={() => submit(c.name, coverSrc)}
                    data-testid={`category-${c.name.toLowerCase()}`}
                    className={`group relative h-28 sm:h-36 md:h-40 rounded-xl sm:rounded-2xl overflow-hidden text-left shadow-sm hover:scale-[1.02] active:scale-[0.98] transition-all bg-gradient-to-br ${
                      c.color || "from-neutral-800 to-zinc-900"
                    } cursor-pointer`}
                  >
                    {coverSrc && (
                      <img
                        src={coverSrc}
                        alt={c.name}
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                        className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-black/10" />
                    <div className="absolute inset-x-0 bottom-0 p-2.5 sm:p-3.5 text-white z-10">
                      <span className="font-display text-sm sm:text-base md:text-lg font-bold drop-shadow-md tracking-tight leading-tight line-clamp-2 block">
                        {c.name}
                      </span>
                      {c.description && (
                        <span className="text-[10px] sm:text-[11px] text-white/80 line-clamp-1 mt-0.5 drop-shadow-xs font-medium">
                          {c.description}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {searched && loading && !results && (
        <div className="flex items-center justify-center py-24" data-testid="search-loading">
          <Loader2 className="animate-spin text-primary" size={30} />
        </div>
      )}

      {searched && !loading && !hasResults && (
        <div
          className="flex flex-col items-center justify-center py-24 text-center"
          data-testid="search-no-results"
        >
          <SearchX size={44} className="text-muted-foreground mb-3" />
          <p className="font-display text-lg font-semibold">No results for "{query}"</p>
          <p className="text-muted-foreground mt-1">Try a different search term.</p>
        </div>
      )}

      {searched && hasResults && (
        <div
          className={`space-y-8 transition-opacity duration-200 ${
            loading ? "opacity-60" : "opacity-100"
          }`}
        >
          {results.artists && results.artists.length > 0 && (
            <Rail title={t("artists", "Artists")} testid="search-artists">
              {results.artists.slice(0, 5).map((a, i) => (
                <ArtistCard
                  key={a.name}
                  artist={a}
                  testid={`search-artist-${i}`}
                  className={i === 4 ? "hidden lg:block" : ""}
                  onClick={() => {
                    saveRecent(a.name, (a as any).image || a.coverUrl);
                    navigate(`/artist/${encodeURIComponent(a.name)}`);
                  }}
                />
              ))}
            </Rail>
          )}

          {results.songs && results.songs.length > 0 && (
            <section>
              <h2 className="font-display text-xl font-bold mb-4">{t("songs", "Songs")}</h2>
              <SongList
                songs={results.songs}
                testid="search-songs"
                onSongClick={(song) => saveRecent(song.title || song.artist, song.coverUrl)}
              />
            </section>
          )}
        </div>
      )}
    </div>
  );
}
