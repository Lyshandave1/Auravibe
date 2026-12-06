import React, { useMemo, useState, useEffect } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { useData } from "@/context/DataContext";
import { usePlayer } from "@/context/PlayerContext";
import { useLanguage } from "@/context/LanguageContext";
import { SongList } from "@/components/SongList";
import { PlaylistCard } from "@/components/cards/PlaylistCard";
import { ArtistCard } from "@/components/cards/ArtistCard";
import { useUI } from "@/context/UIContext";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Plus, Upload, Play, Shuffle, Music2 } from "lucide-react";
import { api, resolveUrl } from "@/lib/api";
import { Song } from "@/types";

export default function Library() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") || "recent";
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
  const { openCreatePlaylist, openUpload } = useUI();
  const { t } = useLanguage();
  const [sort, setSort] = useState("added");
  const navigate = useNavigate();

  const [artistCovers, setArtistCovers] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem("av_artist_covers_cache") || "{}");
    } catch {
      return {};
    }
  });

  const TABS = [
    { id: "recent", label: t("library_recently_played", "Recently Played") },
    { id: "favorites", label: t("library_favorites", "Favorites") },
    { id: "playlists", label: t("library_playlists", "Playlists") },
    { id: "songs", label: t("library_songs", "Songs") },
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
    const seen = new Set<string>();
    const out: Song[] = [];
    const safeHistory = Array.isArray(history) ? history : [];
    for (const h of safeHistory) {
      if (h?.song?.id && !seen.has(h.song.id)) {
        seen.add(h.song.id);
        out.push(h.song);
      }
    }
    return out;
  }, [history]);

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

  const artists = useMemo(() => {
    const map = new Map<string, { name: string; coverUrl?: string }>();
    librarySongs.forEach((s) => {
      const key = s.artist?.toLowerCase().trim();
      if (key && !map.has(key)) {
        map.set(key, { name: s.artist, coverUrl: s.coverUrl });
      }
    });

    (followedArtists || []).forEach((art) => {
      const key = art?.name?.toLowerCase().trim();
      if (key && !map.has(key)) {
        const cover = art.coverUrl || artistCovers[key] || "";
        map.set(key, {
          name: art.name,
          coverUrl: cover || "",
        });
      }
    });
    return Array.from(map.values());
  }, [librarySongs, followedArtists, artistCovers]);

  const attemptedArtistCoversRef = React.useRef<Set<string>>(new Set());

  useEffect(() => {
    if (tab !== "artists" || artists.length === 0) return;

    const missing = artists.filter((a) => {
      const key = a.name.toLowerCase().trim();
      return (
        !artistCovers[key] &&
        !a.coverUrl &&
        !attemptedArtistCoversRef.current.has(key)
      );
    });

    if (missing.length === 0) return;

    missing.forEach((a) => attemptedArtistCoversRef.current.add(a.name.toLowerCase().trim()));

    let mounted = true;
    Promise.all(
      missing.map(async (art) => {
        try {
          const res = await api.get("/music/search", {
            params: { q: art.name, limit: 10 },
          });
          const artistMatches: any[] = res.data?.artists || [];
          const bestArtistImg =
            artistMatches[0]?.imageUrl ||
            artistMatches[0]?.picture ||
            artistMatches[0]?.image ||
            artistMatches[0]?.coverUrl ||
            "";
          if (bestArtistImg) {
            return {
              key: art.name.toLowerCase().trim(),
              coverUrl: bestArtistImg,
            };
          }

          const songs: Song[] = res.data?.songs || [];
          const matched =
            songs.find(
              (s) =>
                s.artist?.toLowerCase().includes(art.name.toLowerCase()) ||
                art.name.toLowerCase().includes(s.artist?.toLowerCase())
            ) || songs[0];

          if (matched && matched.coverUrl) {
            return {
              key: art.name.toLowerCase().trim(),
              coverUrl: matched.coverUrl,
            };
          }
        } catch {}
        return null;
      })
    ).then((results) => {
      if (!mounted) return;
      const updates: Record<string, string> = {};
      results.forEach((r) => {
        if (r && r.key && r.coverUrl) {
          updates[r.key] = r.coverUrl;
        }
      });
      if (Object.keys(updates).length > 0) {
        setArtistCovers((prev) => {
          const next = { ...prev, ...updates };
          try {
            localStorage.setItem("av_artist_covers_cache", JSON.stringify(next));
          } catch {}
          return next;
        });
      }
    });

    return () => {
      mounted = false;
    };
  }, [tab, artists, artistCovers]);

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
      {["recent", "songs", "favorites"].includes(tab) &&
        (() => {
          const source =
            tab === "recent" ? recentSongs : tab === "favorites" ? favorites : librarySongs;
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
                    : tab === "recent"
                      ? "Songs you play will appear here"
                      : "Your songs will appear here"
                }
                onRemove={
                  tab === "songs"
                    ? (s: Song) => (s.source === "upload" ? deleteUpload(s.id) : toggleFavorite(s))
                    : tab === "favorites"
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
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5">
              {albums.map((al, i) => (
                <div
                  key={al.name}
                  className="group w-full cursor-pointer"
                  onClick={() => playCollection(al.songs, 0, false)}
                  data-testid={`library-album-${i}`}
                >
                  <div className="relative rounded-xl overflow-hidden aspect-square shadow-lg">
                    <img
                      src={resolveUrl(al.coverUrl)}
                      alt={al.name}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                  </div>
                  <p className="mt-2 text-sm font-semibold truncate">{al.name}</p>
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
