import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { readCache, writeCache } from "@/lib/cache";
import { useAuth } from "./auth-context";
import {
  HistoryItem,
  Playlist,
  Song,
  SubscriptionDetails,
  UserSettings,
  UserStats,
} from "@/types/api";

export interface FollowedArtist {
  id?: string;
  name: string;
  coverUrl?: string;
}

interface DataContextValue {
  favorites: Song[];
  favoriteIds: Set<string>;
  followedArtists: FollowedArtist[];
  followedArtistKeys: Set<string>;
  playlists: Playlist[];
  history: HistoryItem[];
  settings: UserSettings;
  stats: UserStats | null;
  subscription: SubscriptionDetails | null;
  refreshUserData: () => Promise<void>;
  toggleFavorite: (song: Song) => Promise<boolean>;
  toggleFollowArtist: (artistName: string, coverUrl?: string) => Promise<boolean>;
  recordPlay: (song: Song) => Promise<void>;
  updateSettings: (patch: Partial<UserSettings>) => Promise<void>;
  createPlaylist: (name: string, description?: string) => Promise<Playlist | null>;
  renamePlaylist: (playlistId: string, name: string, description?: string) => Promise<boolean>;
  deletePlaylist: (playlistId: string) => Promise<boolean>;
  addSongToPlaylist: (playlistId: string, song: Song) => Promise<boolean>;
  removeSongFromPlaylist: (playlistId: string, songId: string) => Promise<boolean>;
}

const DEFAULT_SETTINGS: UserSettings = {
  theme: "dark",
  autoplay: true,
  crossfade: false,
  audioQuality: "high",
  saveHistory: true,
  personalized: true,
  notifications: true,
  language: "en",
};

const DataContext = createContext<DataContextValue>({
  favorites: [],
  favoriteIds: new Set(),
  followedArtists: [],
  followedArtistKeys: new Set(),
  playlists: [],
  history: [],
  settings: DEFAULT_SETTINGS,
  stats: null,
  subscription: null,
  refreshUserData: async () => {},
  toggleFavorite: async () => false,
  toggleFollowArtist: async () => false,
  recordPlay: async () => {},
  updateSettings: async () => {},
  createPlaylist: async () => null,
  renamePlaylist: async () => false,
  deletePlaylist: async () => false,
  addSongToPlaylist: async () => false,
  removeSongFromPlaylist: async () => false,
});

function normalizeArtistKey(name: string): string {
  return (name || "").toLowerCase().trim().replace(/[-_.'’`\s]/g, "");
}

export function DataProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [favorites, setFavorites] = useState<Song[]>([]);
  const [followedArtists, setFollowedArtists] = useState<FollowedArtist[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [stats, setStats] = useState<UserStats | null>(null);
  const [subscription, setSubscription] = useState<SubscriptionDetails | null>(null);

  const favoriteIds = React.useMemo(
    () => new Set(favorites.map((s) => String(s.id))),
    [favorites]
  );

  const followedArtistKeys = React.useMemo(
    () => new Set(followedArtists.map((a) => normalizeArtistKey(a.name))),
    [followedArtists]
  );

  const refreshUserData = useCallback(async () => {
    if (!user) {
      setFavorites([]);
      setFollowedArtists([]);
      setPlaylists([]);
      setHistory([]);
      setStats(null);
      setSubscription(null);
      return;
    }

    const uid = user.userId || user.id || "u";
    // Instant hydrate from disk cache before network finishes
    const [cFav, cPl, cHist, cSet, cStats, cSub, cFol] = await Promise.all([
      readCache<Song[]>(`u_${uid}_favs`),
      readCache<Playlist[]>(`u_${uid}_pls`),
      readCache<HistoryItem[]>(`u_${uid}_hist`),
      readCache<UserSettings>(`u_${uid}_set`),
      readCache<UserStats>(`u_${uid}_stats`),
      readCache<SubscriptionDetails>(`u_${uid}_sub`),
      readCache<FollowedArtist[]>(`u_${uid}_fol`),
    ]);
    if (cFav) setFavorites(cFav);
    if (cPl) setPlaylists(cPl);
    if (cHist) setHistory(cHist);
    if (cSet) setSettings({ ...DEFAULT_SETTINGS, ...cSet });
    if (cStats) setStats(cStats);
    if (cSub) setSubscription(cSub);
    if (cFol) setFollowedArtists(cFol);

    const [favRes, plRes, histRes, setRes, statsRes, subRes, followRes] = await Promise.allSettled([
      api.get<Song[]>("/favorites"),
      api.get<Playlist[]>("/playlists"),
      api.get<HistoryItem[]>("/history"),
      api.get<UserSettings>("/settings"),
      api.get<UserStats>("/stats"),
      api.get<SubscriptionDetails>("/subscription/status"),
      api.get<FollowedArtist[]>("/artists/followed"),
    ]);

    if (favRes.status === "fulfilled" && Array.isArray(favRes.value.data)) {
      setFavorites(favRes.value.data);
      writeCache(`u_${uid}_favs`, favRes.value.data);
    }
    if (followRes.status === "fulfilled" && Array.isArray(followRes.value.data)) {
      setFollowedArtists(followRes.value.data);
      writeCache(`u_${uid}_fol`, followRes.value.data);
    }
    if (plRes.status === "fulfilled" && Array.isArray(plRes.value.data)) {
      setPlaylists(plRes.value.data);
      writeCache(`u_${uid}_pls`, plRes.value.data);
    }
    if (histRes.status === "fulfilled" && Array.isArray(histRes.value.data)) {
      setHistory(histRes.value.data);
      writeCache(`u_${uid}_hist`, histRes.value.data);
    }
    if (setRes.status === "fulfilled" && setRes.value.data) {
      setSettings({ ...DEFAULT_SETTINGS, ...setRes.value.data });
      writeCache(`u_${uid}_set`, setRes.value.data);
    }
    if (statsRes.status === "fulfilled" && statsRes.value.data) {
      setStats(statsRes.value.data);
      writeCache(`u_${uid}_stats`, statsRes.value.data);
    }
    if (subRes.status === "fulfilled" && subRes.value.data) {
      setSubscription(subRes.value.data);
      writeCache(`u_${uid}_sub`, subRes.value.data);
    }
  }, [user]);

  useEffect(() => {
    refreshUserData();
  }, [refreshUserData]);

  const toggleFavorite = useCallback(
    async (song: Song): Promise<boolean> => {
      if (!user) return false;
      const uid = user.userId || user.id || "u";
      const isFav = favoriteIds.has(String(song.id));
      setFavorites((prev) => {
        const next = isFav
          ? prev.filter((x) => String(x.id) !== String(song.id))
          : [song, ...prev];
        writeCache(`u_${uid}_favs`, next);
        return next;
      });
      try {
        await api.post("/favorites/toggle", song);
        return true;
      } catch {
        refreshUserData();
        return false;
      }
    },
    [user, favoriteIds, refreshUserData]
  );

  const toggleFollowArtist = useCallback(
    async (artistName: string, coverUrl = ""): Promise<boolean> => {
      if (!user || !artistName.trim()) return false;
      const uid = user.userId || user.id || "u";
      const key = normalizeArtistKey(artistName);
      const isFollowing = followedArtistKeys.has(key);
      setFollowedArtists((prev) => {
        const next = isFollowing
          ? prev.filter((a) => normalizeArtistKey(a.name) !== key)
          : [{ name: artistName, coverUrl }, ...prev];
        writeCache(`u_${uid}_fol`, next);
        return next;
      });
      try {
        await api.post("/artists/follow/toggle", { artistName, name: artistName, coverUrl });
        return true;
      } catch {
        refreshUserData();
        return false;
      }
    },
    [user, followedArtistKeys, refreshUserData]
  );

  const recordPlay = useCallback(
    async (song: Song) => {
      if (!user || !song?.id || settings.saveHistory === false) return;
      const uid = user.userId || user.id || "u";
      // Optimistically prepend to Recently Played so Library updates in 0ms
      setHistory((prev) => {
        const entry: HistoryItem = {
          id: `local_${song.id}_${Date.now()}`,
          played_at: new Date().toISOString(),
          song,
        };
        const next = [entry, ...prev.filter((h) => String(h.song?.id) !== String(song.id))].slice(0, 100);
        writeCache(`u_${uid}_hist`, next);
        return next;
      });
      try {
        await api.post("/history", song);
      } catch {}
    },
    [user, settings.saveHistory]
  );

  const updateSettings = useCallback(
    async (patch: Partial<UserSettings>) => {
      const uid = user?.userId || user?.id || "u";
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        if (user) writeCache(`u_${uid}_set`, next);
        return next;
      });
      if (!user) return;
      try {
        await api.put("/settings", patch);
      } catch {}
    },
    [user]
  );

  const createPlaylist = useCallback(
    async (name: string, description = ""): Promise<Playlist | null> => {
      if (!user || !name.trim()) return null;
      const uid = user.userId || user.id || "u";
      try {
        const res = await api.post<Playlist>("/playlists", {
          name: name.trim(),
          description: description.trim(),
        });
        if (res.data) {
          setPlaylists((prev) => {
            const next = [res.data, ...prev];
            writeCache(`u_${uid}_pls`, next);
            return next;
          });
        }
        return res.data;
      } catch {
        return null;
      }
    },
    [user]
  );

  const renamePlaylist = useCallback(
    async (playlistId: string, name: string, description?: string): Promise<boolean> => {
      if (!user || !name.trim()) return false;
      const uid = user.userId || user.id || "u";
      const cleanName = name.trim();
      setPlaylists((prev) => {
        const next = prev.map((pl) =>
          String(pl.id) === String(playlistId)
            ? { ...pl, name: cleanName, description: description ?? pl.description }
            : pl
        );
        writeCache(`u_${uid}_pls`, next);
        return next;
      });
      try {
        await api.put(`/playlists/${encodeURIComponent(playlistId)}`, {
          name: cleanName,
          description,
        });
        return true;
      } catch {
        refreshUserData();
        return false;
      }
    },
    [user, refreshUserData]
  );

  const deletePlaylist = useCallback(
    async (playlistId: string): Promise<boolean> => {
      if (!user) return false;
      const uid = user.userId || user.id || "u";
      setPlaylists((prev) => {
        const next = prev.filter((pl) => String(pl.id) !== String(playlistId));
        writeCache(`u_${uid}_pls`, next);
        return next;
      });
      try {
        await api.delete(`/playlists/${encodeURIComponent(playlistId)}`);
        return true;
      } catch {
        refreshUserData();
        return false;
      }
    },
    [user, refreshUserData]
  );

  const addSongToPlaylist = useCallback(
    async (playlistId: string, song: Song): Promise<boolean> => {
      if (!user) return false;
      const uid = user.userId || user.id || "u";
      // Optimistic 0ms UI update
      setPlaylists((prev) => {
        const next = prev.map((pl) => {
          if (String(pl.id) !== String(playlistId)) return pl;
          const existing = pl.songs || [];
          if (existing.some((s) => String(s.id) === String(song.id))) return pl;
          const updatedSongs = [...existing, song];
          return {
            ...pl,
            songs: updatedSongs,
            songCount: updatedSongs.length,
            song_count: updatedSongs.length,
            coverUrl: pl.coverUrl || song.coverUrl || "",
            cover_url: pl.cover_url || song.coverUrl || "",
          };
        });
        writeCache(`u_${uid}_pls`, next);
        return next;
      });
      try {
        await api.post(`/playlists/${playlistId}/songs`, song);
        return true;
      } catch {
        refreshUserData();
        return false;
      }
    },
    [user, refreshUserData]
  );

  const removeSongFromPlaylist = useCallback(
    async (playlistId: string, songId: string): Promise<boolean> => {
      if (!user) return false;
      const uid = user.userId || user.id || "u";
      // Optimistic 0ms UI update (also updates/clears cover immediately!)
      setPlaylists((prev) => {
        const next = prev.map((pl) => {
          if (String(pl.id) !== String(playlistId)) return pl;
          const updatedSongs = (pl.songs || []).filter((s) => String(s.id) !== String(songId));
          const nextCover = updatedSongs[0]?.coverUrl || "";
          return {
            ...pl,
            songs: updatedSongs,
            songCount: updatedSongs.length,
            song_count: updatedSongs.length,
            coverUrl: nextCover,
            cover_url: nextCover,
          };
        });
        writeCache(`u_${uid}_pls`, next);
        return next;
      });
      try {
        await api.delete(`/playlists/${playlistId}/songs/${encodeURIComponent(songId)}`);
        return true;
      } catch {
        refreshUserData();
        return false;
      }
    },
    [user, refreshUserData]
  );

  return (
    <DataContext.Provider
      value={{
        favorites,
        favoriteIds,
        followedArtists,
        followedArtistKeys,
        playlists,
        history,
        settings,
        stats,
        subscription,
        refreshUserData,
        toggleFavorite,
        toggleFollowArtist,
        recordPlay,
        updateSettings,
        createPlaylist,
        renamePlaylist,
        deletePlaylist,
        addSongToPlaylist,
        removeSongFromPlaylist,
      }}
    >
      {children}
    </DataContext.Provider>
  );
}

export function useData() {
  return useContext(DataContext);
}
