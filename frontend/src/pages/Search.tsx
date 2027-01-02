import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import {
  api,
  getActiveRegionCode,
  getCachedCategoriesSync,
  fetchStableCategories,
} from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { ArtistCard } from "@/components/cards/ArtistCard";
import { SongList } from "@/components/SongList";
import { Rail } from "@/components/Rail";
import { prefetchArtistProfile, seedManyArtistPreviews } from "@/lib/artists";
import { prewarmDesktopTracks } from "@/lib/prewarm";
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

const searchMemoryCache = new Map<string, SearchResults>();

function readSessionSearchCache(key: string): SearchResults | null {
  const mem = searchMemoryCache.get(key);
  if (mem) return mem;
  try {
    const raw = sessionStorage.getItem(`av_s_${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SearchResults;
    if (parsed && Array.isArray(parsed.songs)) {
      searchMemoryCache.set(key, parsed);
      return parsed;
    }
  } catch {}
  return null;
}

function writeSessionSearchCache(key: string, data: SearchResults) {
  searchMemoryCache.set(key, data);
  try {
    sessionStorage.setItem(`av_s_${key}`, JSON.stringify(data));
  } catch {}
}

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
  const regionCode = getActiveRegionCode();
  const initialCached = initialQuery
    ? readSessionSearchCache(`${regionCode}:${initialQuery.toLowerCase().trim()}`)
    : null;

  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<SearchResults | null>(initialCached || null);
  const [loading, setLoading] = useState(Boolean(initialQuery && !initialCached));
  const [searched, setSearched] = useState(Boolean(initialQuery));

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
  const searchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
    };
  }, []);

  const [dbCategories, setDbCategories] = useState<CategoryItem[]>(() =>
    getCachedCategoriesSync()
  );
  const [loadingCategories, setLoadingCategories] = useState(
    () => getCachedCategoriesSync().length === 0
  );

  // Lookup map so Recently Searched chips matching a Category ALWAYS display the exact same cover as the Category card!
  const categoryCoverByLowerName = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of dbCategories) {
      if (c?.name && c.coverUrl && !c.coverUrl.includes("unsplash.com")) {
        map.set(c.name.toLowerCase().trim(), c.coverUrl);
      }
    }
    return map;
  }, [dbCategories]);

  useEffect(() => {
    let mounted = true;
    fetchStableCategories()
      .then((cats) => {
        if (mounted && cats.length > 0) {
          setDbCategories(cats);
        }
      })
      .finally(() => {
        if (mounted) setLoadingCategories(false);
      });
    return () => {
      mounted = false;
    };
  }, [regionCode]);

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

  // Silently prefetch top 6 visible Browse Categories so clicking any category card is 0ms instant!
  useEffect(() => {
    if (!dbCategories.length) return;
    const cc = getActiveRegionCode();
    const timer = setTimeout(() => {
      dbCategories.slice(0, 6).forEach((cat) => {
        const name = (cat?.name || "").trim();
        if (!name) return;
        const cKey = `${cc}:${name.toLowerCase()}`;
        if (readSessionSearchCache(cKey)) return;
        api
          .get("/music/search", { params: { q: name, limit: 40 } })
          .then((res) => {
            const cleaned: SearchResults = {
              ...res.data,
              songs: deduplicateClientSongs(res.data?.songs || []),
            };
            if (Array.isArray(res.data?.artists)) {
              seedManyArtistPreviews(res.data.artists, true);
            }
            writeSessionSearchCache(cKey, cleaned);
          })
          .catch(() => {});
      });
    }, 550);
    return () => clearTimeout(timer);
  }, [dbCategories]);

  const runSearch = useCallback(async (term: string) => {
    const cleanTerm = term ? term.trim() : "";
    const cacheKey = `${getActiveRegionCode()}:${cleanTerm.toLowerCase()}`;
    currentSearchTermRef.current = cacheKey;

    if (searchAbortRef.current) {
      searchAbortRef.current.abort();
      searchAbortRef.current = null;
    }

    if (!cleanTerm) {
      setResults(null);
      setSearched(false);
      setLoading(false);
      return;
    }

    const existing = readSessionSearchCache(cacheKey);
    if (existing) {
      setResults(existing);
      setSearched(true);
      setLoading(false);
      if (existing.songs?.length) prewarmDesktopTracks(existing.songs, 8);
      return;
    }

    const controller = new AbortController();
    searchAbortRef.current = controller;

    setLoading(true);
    setSearched(true);
    try {
      const res = await api.get("/music/search", {
        params: { q: cleanTerm, limit: 60, fast: 1 },
        signal: controller.signal,
      });
      if (!controller.signal.aborted && currentSearchTermRef.current === cacheKey) {
        const cleanedData: SearchResults = {
          ...res.data,
          songs: deduplicateClientSongs(res.data?.songs || []),
        };
        if (Array.isArray(res.data?.artists)) {
          seedManyArtistPreviews(res.data.artists, true);
          res.data.artists.slice(0, 2).forEach((a: any) => {
            if (a?.name) prefetchArtistProfile(a.name);
          });
        }
        writeSessionSearchCache(cacheKey, cleanedData);
        setResults(cleanedData);
        if (cleanedData.songs.length > 0) prewarmDesktopTracks(cleanedData.songs, 8);
      }
    } catch (err: any) {
      if (
        controller.signal.aborted ||
        err?.code === "ERR_CANCELED" ||
        err?.name === "CanceledError"
      ) {
        return;
      }
      if (currentSearchTermRef.current === cacheKey) {
        setResults({ songs: [], artists: [], albums: [] });
      }
    } finally {
      if (!controller.signal.aborted && currentSearchTermRef.current === cacheKey) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const q = (urlParams.get("q") || "").trim();
    setQuery(q);
    runSearch(q);
  }, [urlParams, runSearch]);

  const submit = (term: RecentItem, image: string | null = null) => {
    const termStr = typeof term === "string" ? term : term.term;
    const canonicalCatImg = categoryCoverByLowerName.get(termStr.toLowerCase().trim()) || null;
    setQuery(termStr);
    setUrlParams({ q: termStr });
    saveRecent(
      termStr,
      canonicalCatImg || image || (typeof term === "object" ? term.image : null)
    );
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
                  className="text-sm font-medium text-primary hover:text-primary/80 transition-colors cursor-pointer"
                >
                  {t("clear", "Clear")}
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {recent.map((item, index) => {
                  const term = typeof item === "string" ? item : item.term;
                  const canonicalCatCover = categoryCoverByLowerName.get(
                    term.toLowerCase().trim()
                  );
                  const rawImg =
                    canonicalCatCover || (typeof item === "object" && item.image ? item.image : "");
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
                          decoding="async"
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
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-3 md:gap-4 w-full">
              {Array.from({ length: 15 }).map((_, i) => (
                <div
                  key={i}
                  className="h-28 sm:h-36 md:h-40 rounded-xl sm:rounded-2xl bg-card/40 border border-border/40 animate-pulse"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-3 md:gap-4 w-full">
              {dbCategories.map((c, idx) => {
                const coverSrc =
                  c.coverUrl && !c.coverUrl.includes("unsplash.com") ? c.coverUrl : undefined;

                return (
                  <button
                    key={c.name}
                    onClick={() => submit(c.name, coverSrc)}
                    data-testid={`category-${c.name.toLowerCase()}`}
                    className={`group relative h-28 sm:h-36 md:h-40 rounded-xl sm:rounded-2xl overflow-hidden text-left shadow-sm hover:scale-[1.02] active:scale-[0.98] transition-all bg-gradient-to-br ${
                      c.color || "from-neutral-800 to-zinc-900"
                    } cursor-pointer touch-manipulation`}
                  >
                    {coverSrc && (
                      <img
                        src={coverSrc}
                        alt={c.name}
                        loading={idx < 10 ? "eager" : "lazy"}
                        decoding="async"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                        className="absolute inset-0 w-full h-full object-cover object-[center_22%] transition-transform duration-500 group-hover:scale-105"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/15" />
                    <div className="absolute inset-x-0 bottom-0 p-2.5 sm:p-3.5 text-white z-10">
                      <span className="font-display text-sm sm:text-base md:text-lg font-bold [text-shadow:0_1px_6px_rgba(0,0,0,0.85)] tracking-tight leading-tight line-clamp-2 block">
                        {c.name}
                      </span>
                      {c.description && (
                        <span className="text-[11px] sm:text-xs text-white/90 line-clamp-1 mt-0.5 [text-shadow:0_1px_4px_rgba(0,0,0,0.85)] font-medium">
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
                  className={i === 3 ? "sm:hidden md:block" : i === 4 ? "hidden lg:block" : ""}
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
