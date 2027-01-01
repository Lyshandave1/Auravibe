import React, { useMemo, useState, useEffect } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { useData } from "@/context/DataContext";
import { usePlayer } from "@/context/PlayerContext";
import { useLanguage } from "@/context/LanguageContext";
import { SongList } from "@/components/SongList";
import { PlaylistCard } from "@/components/cards/PlaylistCard";
import { ArtistCard } from "@/components/cards/ArtistCard";
import { useUI } from "@/context/UIContext";
import { useAuth } from "@/context/AuthContext";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Plus, Upload, Play, Shuffle, Music2 } from "lucide-react";
import { resolveUrl } from "@/lib/api";
import {
  extractPrimaryArtistNameClient,
  getOfficialArtistPortrait,
  fetchOfficialArtistPortraits,
  prefetchArtistProfile,
} from "@/lib/artists";
import { prewarmDesktopTracks } from "@/lib/prewarm";
import { Song } from "@/types";

export default function Library() {
  const [params, setParams] = useSearchParams();
  const rawTab = params.get("tab") || "recent";
  const tab = rawTab === "songs" ? "recent" : rawTab;
  const {
    favorites,
    playlists,
    uploads,
    history,
    followedArtists,
    dataLoading,
    deleteUpload,
    toggleFavorite,
  } = useData();
  const { playCollection } = usePlayer();
  const { openCreatePlaylist, openUpload, promptSignIn } = useUI();
  const { user, loading: authLoading } = useAuth();
  const { t } = useLanguage();
  const [sort, setSort] = useState("added");
  const navigate = useNavigate();

  useEffect(() => {
    if (!authLoading && !user) {
      promptSignIn();
    }
  }, [authLoading, user, promptSignIn]);

  const [artistCovers, setArtistCovers] = useState<Record<string, string>>({});

  const TABS = [
    { id: "recent", label: t("library_recently_played", "Recently Played") },
    { id: "favorites", label: t("library_favorites", "Favorites") },
    { id: "playlists", label: t("library_playlists", "Playlists") },
    { id: "albums", label: t("library_albums", "Albums") },
    { id: "artists", label: t("library_artists", "Artists") },
  ];

  useEffect(() => {
    setSort("added");
  }, [tab]);

  const setTab = (tKey: string) => setParams({ tab: tKey }, { replace: true });

  const librarySongs = useMemo(() => {
    const map = new Map<string, Song>();
    const safeUploads = Array.isArray(uploads) ? uploads : [];
    const safeFavorites = Array.isArray(favorites) ? favorites : [];
    safeUploads.forEach((s) => s?.id && map.set(s.id, s));
    safeFavorites.forEach((s) => {
      if (s?.id && !map.has(s.id)) map.set(s.id, s);
    });
    return Array.from(map.values());
  }, [uploads, favorites]);

  const recentSongs = useMemo(() => {
    const seenIds = new Set<string>();
    const seenTitles = new Set<string>();
    const out: Song[] = [];
    const safeHistory = Array.isArray(history) ? history : [];
    for (const h of safeHistory) {
      const s = h?.song;
      if (!s?.id) continue;
      const titleKey = `${(s.title || "").toLowerCase().trim()}::${(s.artist || "").toLowerCase().trim()}`;
      if (seenIds.has(s.id) || (s.title && seenTitles.has(titleKey))) continue;
      seenIds.add(s.id);
      if (s.title) seenTitles.add(titleKey);
      out.push(s);
    }
    return out;
  }, [history]);

  // Pre-warm visible songs & followed artists per active Library tab for instant playback & navigation
  useEffect(() => {
    if (tab === "recent" && recentSongs.length > 0) {
      prewarmDesktopTracks(recentSongs, 8);
    } else if (tab === "favorites" && Array.isArray(favorites) && favorites.length > 0) {
      prewarmDesktopTracks(favorites, 8);
    } else if (tab === "playlists" && Array.isArray(playlists) && playlists.length > 0) {
      const leads = playlists.slice(0, 6).map((p) => p.songs?.[0]).filter(Boolean) as Song[];
      if (leads.length > 0) prewarmDesktopTracks(leads, 6);
    } else if (tab === "artists" && Array.isArray(followedArtists) && followedArtists.length > 0) {
      followedArtists.slice(0, 4).forEach((fa) => {
        if (fa?.name) prefetchArtistProfile(fa.name);
      });
    }
  }, [tab, recentSongs, favorites, playlists, followedArtists]);

  const sortSongs = (songsList: Song[]) => {
    const arr = [...songsList];
    if (sort === "title") arr.sort((a, b) => (a.title || "").localeCompare(b.title || ""));
    else if (sort === "artist") arr.sort((a, b) => (a.artist || "").localeCompare(b.artist || ""));
    return arr;
  };

  const albums = useMemo(() => {
    const map = new Map<
      string,
      { name: string; artist: string; coverUrl?: string; songs: Song[] }
    >();
    librarySongs.forEach((s) => {
      if (s.album && !map.has(s.album)) {
        map.set(s.album, {
          name: s.album,
          artist: s.artist,
          coverUrl: s.coverUrl,
          songs: [],
        });
      }
      if (s.album) {
        map.get(s.album)!.songs.push(s);
      }
    });
    return Array.from(map.values());
  }, [librarySongs]);

  // Build clean primary artist list and NEVER use a song's album cover (e.g., Toy Story 5 / single art) as the artist's portrait!
  const artists = useMemo(() => {
    const map = new Map<string, { name: string; coverUrl?: string }>();
    librarySongs.forEach((s) => {
      const primary = extractPrimaryArtistNameClient(s.artist);
      const key = primary.toLowerCase().trim();
      if (key && !map.has(key)) {
        const official = getOfficialArtistPortrait(primary) || artistCovers[key] || "";
        map.set(key, { name: primary, coverUrl: official });
      }
    });

    (followedArtists || []).forEach((art) => {
      const primary = extractPrimaryArtistNameClient(art?.name);
      const key = primary.toLowerCase().trim();
      if (!key) return;
      const official = getOfficialArtistPortrait(primary) || artistCovers[key] || "";
      if (!map.has(key)) {
        map.set(key, {
          name: primary,
          coverUrl: official,
        });
      } else if (official && !map.get(key)!.coverUrl) {
        map.set(key, { name: map.get(key)!.name, coverUrl: official });
      }
    });
    return Array.from(map.values());
  }, [librarySongs, followedArtists, artistCovers]);

  const attemptedArtistCoversRef = React.useRef<Set<string>>(new Set());

  useEffect(() => {
    if (artists.length === 0) return;

    const missingNames = artists
      .filter((a) => {
        const key = a.name.toLowerCase().trim();
        return !a.coverUrl && !attemptedArtistCoversRef.current.has(key);
      })
      .map((a) => a.name);

    if (missingNames.length === 0) return;

    missingNames.forEach((n) => attemptedArtistCoversRef.current.add(n.toLowerCase().trim()));

    let mounted = true;
    fetchOfficialArtistPortraits(missingNames).then((resolvedMap) => {
      if (!mounted || Object.keys(resolvedMap).length === 0) return;
      setArtistCovers((prev) => ({ ...prev, ...resolvedMap }));
    });

    return () => {
      mounted = false;
    };
  }, [artists]);

  return (
    <div data-testid="library-page" className="w-full">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 md:gap-4 mb-6 md:mb-8">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl md:text-4xl font-bold tracking-tight">
            {t("nav_library", "Library")}
          </h1>
          <p className="text-muted-foreground mt-0.5 text-xs sm:text-sm">
            {librarySongs.length} songs • {playlists.length} playlists
          </p>
        </div>
        <div className="flex items-center justify-start gap-2 pt-1 md:pt-0">
          <Button
            onClick={openUpload}
            variant="outline"
            className="rounded-full gap-1.5 border-border h-8 sm:h-9 px-3 sm:px-4 text-xs font-semibold"
            data-testid="library-upload-btn"
          >
            <Upload size={14} /> {t("library_upload", "Upload")}
          </Button>
          <Button
            onClick={openCreatePlaylist}
            className="rounded-full gap-1.5 h-8 sm:h-9 px-3.5 sm:px-4 text-xs font-semibold shadow-sm"
            data-testid="library-new-playlist-btn"
          >
            <Plus size={14} /> {t("library_new_playlist", "New Playlist")}
          </Button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-4 sm:gap-6 border-b border-border mb-5 overflow-x-auto scrollbar-hide">
        {TABS.map((tItem) => (
          <button
            key={tItem.id}
            onClick={() => setTab(tItem.id)}
            data-testid={`library-tab-${tItem.id}`}
            className={`whitespace-nowrap py-2.5 sm:py-3 text-xs sm:text-sm font-medium border-b-2 transition-colors cursor-pointer ${
              tab === tItem.id
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {tItem.label}
          </button>
        ))}
      </div>

      {/* Sort control and playback controls for song views */}
      {["recent", "favorites"].includes(tab) &&
        (() => {
          const source = tab === "recent" ? recentSongs : favorites;
          const list = tab === "recent" ? source : sortSongs(source);

          if (dataLoading && list.length === 0) {
            return (
              <div className="space-y-3 py-4 animate-pulse">
                {[1, 2, 3, 4, 5, 6].map((k) => (
                  <div key={k} className="h-14 bg-card/60 rounded-xl border border-border/40" />
                ))}
              </div>
            );
          }

          return (
            <div className="animate-fade-in">
              {list.length > 0 && (
                <div className="flex items-center justify-between gap-2 mb-4">
                  <div className="flex items-center gap-1.5 sm:gap-2">
                    <Button
                      onClick={() => playCollection(list, 0, false)}
                      className="rounded-full gap-1.5 bg-primary hover:bg-primary/90 h-7 sm:h-9 px-3 sm:px-4 text-xs font-semibold shadow-sm"
                      data-testid="library-play-all"
                    >
                      <Play size={13} className="fill-current" /> Play
                    </Button>
                    <Button
                      onClick={() => playCollection(list, 0, true)}
                      variant="outline"
                      className="rounded-full gap-1.5 border-border h-7 sm:h-9 px-2.5 sm:px-4 text-xs font-medium"
                      data-testid="library-shuffle"
                    >
                      <Shuffle size={13} /> Shuffle
                    </Button>
                  </div>
                  {tab !== "recent" && (
                    <Select value={sort} onValueChange={setSort}>
                      <SelectTrigger
                        className="w-32 sm:w-40 rounded-full border-border h-7 sm:h-9 px-2.5 sm:px-3 text-xs font-medium"
                        data-testid="library-sort"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="added">Recently Added</SelectItem>
                        <SelectItem value="title">Title</SelectItem>
                        <SelectItem value="artist">Artist</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                </div>
              )}
              <SongList
                songs={list}
                numbered
                emptyText={
                  tab === "favorites"
                    ? "Songs you like will appear here"
                    : "Songs you play will appear here"
                }
                onRemove={
                  tab === "favorites"
                    ? (s: Song) => toggleFavorite(s)
                      : null
                }
                removeLabel={tab === "favorites" ? "Remove from favorites" : "Remove"}
                testid="library-songs"
              />
            </div>
          );
        })()}

      {tab === "playlists" && (
        <div className="animate-fade-in">
          {dataLoading && playlists.length === 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5 animate-pulse">
              {[1, 2, 3, 4, 5].map((k) => (
                <div key={k} className="aspect-square bg-card/60 rounded-xl border border-border/40" />
              ))}
            </div>
          ) : playlists.length === 0 ? (
            <EmptyState
              icon={Music2}
              text="No playlists yet"
              action="Create Playlist"
              onAction={openCreatePlaylist}
            />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5">
              {playlists.map((pl) => (
                <PlaylistCard key={pl.id} playlist={pl} testid={`library-playlist-${pl.id}`} />
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "albums" && (
        <div className="animate-fade-in">
          {albums.length === 0 ? (
            <EmptyState icon={Music2} text="No albums in your library yet" />
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-3 sm:gap-4">
              {albums.map((al, i) => (
                <div
                  key={al.name}
                  className="group w-full cursor-pointer"
                  onClick={() => playCollection(al.songs, 0, false)}
                  data-testid={`library-album-${i}`}
                >
                  <div className="relative rounded-lg sm:rounded-xl overflow-hidden aspect-square shadow-md bg-card">
                    <img
                      src={resolveUrl(al.coverUrl)}
                      alt={al.name}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                  </div>
                  <p className="mt-1.5 sm:mt-2 text-xs sm:text-[13px] font-semibold truncate">{al.name}</p>
                  <p className="text-xs text-muted-foreground truncate">{al.artist}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "artists" && (
        <div className="animate-fade-in">
          {dataLoading && artists.length === 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5 animate-pulse">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((k) => (
                <div key={k} className="flex flex-col items-center gap-2">
                  <div className="w-28 h-28 sm:w-36 sm:h-36 rounded-full bg-card/60 border border-border/40" />
                  <div className="w-20 h-3 bg-card/60 rounded" />
                </div>
              ))}
            </div>
          ) : artists.length === 0 ? (
            <EmptyState icon={Music2} text="No artists in your library yet" />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5">
              {artists.map((a, i) => (
                <ArtistCard
                  key={a.name}
                  artist={a}
                  testid={`library-artist-${i}`}
                  onClick={() => navigate(`/artist/${encodeURIComponent(a.name)}`)}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface EmptyStateProps {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  text: string;
  action?: string;
  onAction?: () => void;
}

function EmptyState({ icon: Icon, text, action, onAction }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <Icon size={44} className="text-muted-foreground mb-3" />
      <p className="text-muted-foreground mb-4">{text}</p>
      {action && (
        <Button onClick={onAction} className="rounded-full bg-primary hover:bg-primary/90 gap-2">
          <Plus size={16} /> {action}
        </Button>
      )}
    </div>
  );
}
