import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  ReactNode,
} from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useUI } from "@/context/UIContext";
import { toast } from "sonner";
import { Song, Playlist, HistoryItem, UserSettings } from "@/types/api";

export interface FollowedArtistItem {
  id?: string;
  name: string;
  coverUrl?: string;
  followedAt?: string;
}

export interface DataContextType {
  favorites: Song[];
  playlists: Playlist[];
  history: HistoryItem[];
  uploads: Song[];
  settings: UserSettings | null;
  followedArtists: FollowedArtistItem[];
  dataLoading: boolean;
  isFavorite: (id: string) => boolean;
  toggleFavorite: (song: Song) => Promise<void>;
  createPlaylist: (name: string, description?: string) => Promise<Playlist>;
  updatePlaylist: (id: string, updates: Partial<Playlist>) => Promise<Playlist>;
  deletePlaylist: (id: string) => Promise<void>;
  addToPlaylist: (playlistId: string, song: Song) => Promise<any>;
  removeFromPlaylist: (playlistId: string, songId: string) => Promise<any>;
  reorderPlaylist: (id: string, songIds: string[]) => Promise<any>;
  clearHistory: () => Promise<void>;
  removeHistoryEntry: (entryId: string) => Promise<void>;
  refreshHistory: () => Promise<void>;
  addHistoryEntry: (song: Song) => void;
  updateSettings: (updates: Partial<UserSettings>) => Promise<void>;
  addUpload: (song: Song) => void;
  deleteUpload: (id: string) => Promise<void>;
  refreshAll: () => Promise<void>;
  isFollowingArtist: (name: string) => boolean;
  toggleFollowArtist: (name: string, coverUrl?: string) => Promise<boolean>;
}

const DataContext = createContext<DataContextType | null>(null);

export const useData = () => {
  const context = useContext(DataContext);
  if (!context) {
    throw new Error("useData must be used within a DataProvider");
  }
  return context;
};

function getCachedItem<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function setCachedItem<T>(key: string, data: T) {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {}
}

function getUserScopedCache<T>(userId: string | undefined | null, key: string, fallback: T): T {
  if (!userId) return fallback;
  const scopedKey = `av_u_${userId}_${key}`;
  const val = getCachedItem<T | null>(scopedKey, null);
  if (val !== null && val !== undefined) {
    if (Array.isArray(fallback) && !Array.isArray(val)) {
      return fallback;
    }
    return val;
  }

  // Migration fallback: check legacy un-scoped key once
  const legacyVal = getCachedItem<T | null>(`av_${key}_cache`, null);
  if (legacyVal !== null && legacyVal !== undefined) {
    if (Array.isArray(fallback) && !Array.isArray(legacyVal)) {
      return fallback;
    }
    setCachedItem(scopedKey, legacyVal);
    try {
      localStorage.removeItem(`av_${key}_cache`);
    } catch {}
    return legacyVal;
  }
  return fallback;
}

function setUserScopedCache<T>(userId: string | undefined | null, key: string, data: T) {
  if (!userId) return;
  setCachedItem(`av_u_${userId}_${key}`, data);
}

export function DataProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { promptSignIn } = useUI();
  const currentUserId = user?.userId || user?.user_id || user?.id || "";

  const [favorites, setFavorites] = useState<Song[]>(() => {
    const c = getUserScopedCache<Song[]>(currentUserId, "favorites", []);
    return Array.isArray(c) ? c : [];
  });
  const [playlists, setPlaylists] = useState<Playlist[]>(() => {
    const c = getUserScopedCache<Playlist[]>(currentUserId, "playlists", []);
    return Array.isArray(c) ? c : [];
  });
  const [history, setHistory] = useState<HistoryItem[]>(() => {
    const c = getUserScopedCache<HistoryItem[]>(currentUserId, "history", []);
    return Array.isArray(c) ? c : [];
  });
  const [uploads, setUploads] = useState<Song[]>(() => {
    const c = getUserScopedCache<Song[]>(currentUserId, "uploads", []);
    return Array.isArray(c) ? c : [];
  });
  const [settings, setSettings] = useState<UserSettings | null>(() =>
    getUserScopedCache<UserSettings | null>(currentUserId, "settings", null)
  );
  const [followedArtists, setFollowedArtists] = useState<FollowedArtistItem[]>(() => {
    const cached = getUserScopedCache<any[]>(currentUserId, "followed_artists", []);
    if (Array.isArray(cached) && cached.length > 0) {
      return cached.map((item) =>
        typeof item === "string" ? { name: item, coverUrl: "" } : item
      );
    }
    return [];
  });

  const [dataLoading, setDataLoading] = useState<boolean>(true);

  const favoriteIds = useMemo(() => {
    const safeFavs = Array.isArray(favorites) ? favorites : [];
    return new Set(
      safeFavs
        .filter((s) => s && typeof s === "object" && s.id)
        .map((s) => s.id)
    );
  }, [favorites]);

  const refreshAll = useCallback(async () => {
    if (!currentUserId) {
      setFavorites([]);
      setPlaylists([]);
      setHistory([]);
      setUploads([]);
      setFollowedArtists([]);
      setSettings(null);
      setDataLoading(false);
      return;
    }
    try {
      const [f, p, h, u, s, fa] = await Promise.all([
        api.get<Song[]>("/favorites").catch(() => ({ data: [] })),
        api.get<Playlist[]>("/playlists").catch(() => ({ data: [] })),
        api.get<HistoryItem[]>("/history").catch(() => ({ data: [] })),
        api.get<Song[]>("/uploads").catch(() => ({ data: [] })),
        api.get<UserSettings>("/settings").catch(() => ({ data: null })),
        api.get<FollowedArtistItem[]>("/artists/followed").catch(() => ({ data: [] })),
      ]);

      const favData = Array.isArray(f?.data)
        ? f.data.filter((s) => s && typeof s === "object" && s.id)
        : Array.isArray((f?.data as any)?.favorites)
        ? (f.data as any).favorites
        : [];
      const playData = Array.isArray(p?.data)
        ? p.data
        : Array.isArray((p?.data as any)?.playlists)
        ? (p.data as any).playlists
        : [];
      const histData = Array.isArray(h?.data)
        ? h.data
        : Array.isArray((h?.data as any)?.history)
        ? (h.data as any).history
        : [];
      const upData = Array.isArray(u?.data) ? u.data : [];
      const setData =
        s?.data && typeof s.data === "object" && !Array.isArray(s.data) ? s.data : null;
      const folData = Array.isArray(fa?.data) ? fa.data : [];

      setFavorites(favData);
      setPlaylists(playData);
      setHistory(histData);
      setUploads(upData);
      setSettings(setData);
      setFollowedArtists(folData);

      setUserScopedCache(currentUserId, "favorites", favData);
      setUserScopedCache(currentUserId, "playlists", playData);
      setUserScopedCache(currentUserId, "history", histData);
      setUserScopedCache(currentUserId, "uploads", upData);
      if (setData) setUserScopedCache(currentUserId, "settings", setData);
      setUserScopedCache(currentUserId, "followed_artists", folData);
    } catch {
      // Ignore background errors
    } finally {
      setDataLoading(false);
    }
  }, [currentUserId]);

  useEffect(() => {
    if (!currentUserId) {
      // Immediately reset private state on logout or unauthenticated session
      setFavorites([]);
      setPlaylists([]);
      setHistory([]);
      setUploads([]);
      setFollowedArtists([]);
      setSettings(null);
      setDataLoading(false);
    } else {
      // Immediately load scoped user cache for zero-flicker transitions
      setFavorites(getUserScopedCache<Song[]>(currentUserId, "favorites", []));
      setPlaylists(getUserScopedCache<Playlist[]>(currentUserId, "playlists", []));
      setHistory(getUserScopedCache<HistoryItem[]>(currentUserId, "history", []));
      setUploads(getUserScopedCache<Song[]>(currentUserId, "uploads", []));
      setSettings(getUserScopedCache<UserSettings | null>(currentUserId, "settings", null));
      setFollowedArtists(
        getUserScopedCache<any[]>(currentUserId, "followed_artists", []).map((item) =>
          typeof item === "string" ? { name: item, coverUrl: "" } : item
        )
      );
      refreshAll();
    }
  }, [currentUserId, refreshAll]);

  const normalizeArtistFollowKey = (s?: string) =>
    (s || "").toLowerCase().trim().replace(/[-_.'’`\s]/g, "");

  const isFollowingArtist = useCallback(
    (name: string) => {
      const target = normalizeArtistFollowKey(name);
      if (!target) return false;
      return followedArtists.some(
        (a) => normalizeArtistFollowKey(a?.name) === target
      );
    },
    [followedArtists]
  );

  const toggleFollowArtist = useCallback(
    async (artistName: string, coverUrl = ""): Promise<boolean> => {
      const cleanName = (artistName || "").trim();
      const targetKey = normalizeArtistFollowKey(cleanName);
      if (!cleanName || !targetKey) return false;

      if (!user) {
        promptSignIn();
        return false;
      }

      const currentlyFollowing = isFollowingArtist(cleanName);
      const nextStatus = !currentlyFollowing;

      // Optimistic state update
      setFollowedArtists((prev) => {
        const next = nextStatus
          ? [
              { name: cleanName, coverUrl },
              ...prev.filter(
                (a) => normalizeArtistFollowKey(a?.name) !== targetKey
              ),
            ]
          : prev.filter(
              (a) => normalizeArtistFollowKey(a?.name) !== targetKey
            );

        setUserScopedCache(currentUserId, "followed_artists", next);
        return next;
      });

      try {
        const res = await api.post("/artists/follow/toggle", {
          artistName: cleanName,
          coverUrl,
        });
        const finalFollowing = res.data?.following ?? nextStatus;
        return finalFollowing;
      } catch (err) {
        // Rollback on error
        setFollowedArtists((prev) => {
          const reverted = currentlyFollowing
            ? [
                { name: cleanName, coverUrl },
                ...prev.filter(
                  (a) => normalizeArtistFollowKey(a?.name) !== targetKey
                ),
              ]
            : prev.filter(
                (a) => normalizeArtistFollowKey(a?.name) !== targetKey
              );

          setUserScopedCache(currentUserId, "followed_artists", reverted);
          return reverted;
        });
        toast.error("Failed to update follow status");
        return currentlyFollowing;
      }
    },
    [user, currentUserId, isFollowingArtist, promptSignIn]
  );

  const refreshHistory = useCallback(async () => {
    try {
      const h = await api.get<HistoryItem[]>("/history");
      setHistory(h.data || []);
      setUserScopedCache(currentUserId, "history", h.data || []);
    } catch {}
  }, [currentUserId]);

  const isFavorite = useCallback((id: string) => favoriteIds.has(id), [favoriteIds]);

  const toggleFavorite = useCallback(
    async (song: Song) => {
      if (!user) {
        promptSignIn();
        return;
      }
      const wasFav = favoriteIds.has(song.id);
      setFavorites((prev) => {
        const next = wasFav ? prev.filter((s) => s.id !== song.id) : [song, ...prev];
        setUserScopedCache(currentUserId, "favorites", next);
        return next;
      });
      try {
        await api.post("/favorites/toggle", song);
      } catch {
        setFavorites((prev) => {
          const reverted = wasFav ? [song, ...prev] : prev.filter((s) => s.id !== song.id);
          setUserScopedCache(currentUserId, "favorites", reverted);
          return reverted;
        });
      }
    },
    [favoriteIds, promptSignIn, user, currentUserId]
  );

  const createPlaylist = useCallback(async (name: string, description = "") => {
    const res = await api.post<Playlist>("/playlists", { name, description });
    setPlaylists((prev) => {
      const next = [res.data, ...prev];
      setUserScopedCache(currentUserId, "playlists", next);
      return next;
    });
    return res.data;
  }, [currentUserId]);

  const updatePlaylist = useCallback(async (id: string, updates: Partial<Playlist>) => {
    const res = await api.put<Playlist>(`/playlists/${id}`, updates);
    const updated = res.data;
    setPlaylists((prev) => {
      const next = prev.map((p) => {
        if (p.id !== id) return p;
        if (updated && updated.id) {
          return {
            ...p,
            ...updated,
            songs: updated.songs || p.songs || [],
          };
        }
        return { ...p, ...updates };
      });
      setUserScopedCache(currentUserId, "playlists", next);
      return next;
    });
    return res.data;
  }, [currentUserId]);

  const deletePlaylist = useCallback(async (id: string) => {
    await api.delete(`/playlists/${id}`);
    setPlaylists((prev) => {
      const next = prev.filter((p) => p.id !== id);
      setUserScopedCache(currentUserId, "playlists", next);
      return next;
    });
  }, [currentUserId]);

  const addToPlaylist = useCallback(async (playlistId: string, song: Song) => {
    const res = await api.post(`/playlists/${playlistId}/songs`, song);
    const updated = res.data;
    setPlaylists((prev) => {
      const next = prev.map((p) => {
        if (p.id !== playlistId) return p;
        if (updated && updated.id && Array.isArray(updated.songs)) {
          return updated;
        }
        const currentSongs = p.songs || [];
        const nextSongs = currentSongs.some((s) => s.id === song.id)
          ? currentSongs
          : [...currentSongs, song];
        return {
          ...p,
          songs: nextSongs,
          song_count: nextSongs.length,
          coverUrl: p.coverUrl || p.cover_url || song.coverUrl,
          cover_url: p.cover_url || p.coverUrl || song.coverUrl,
        };
      });
      setUserScopedCache(currentUserId, "playlists", next);
      return next;
    });
    return updated && updated.id ? updated : { id: playlistId, songs: [song], success: true };
  }, [currentUserId]);

  const removeFromPlaylist = useCallback(async (playlistId: string, songId: string) => {
    const res = await api.delete(`/playlists/${playlistId}/songs/${songId}`);
    const updated = res.data;
    setPlaylists((prev) => {
      const next = prev.map((p) => {
        if (p.id !== playlistId) return p;
        if (updated && updated.id && Array.isArray(updated.songs)) {
          return updated;
        }
        const nextSongs = (p.songs || []).filter((s) => s.id !== songId);
        return {
          ...p,
          songs: nextSongs,
          song_count: nextSongs.length,
        };
      });
      setUserScopedCache(currentUserId, "playlists", next);
      return next;
    });
    return updated && updated.id ? updated : { id: playlistId, songs: [], success: true };
  }, [currentUserId]);

  const reorderPlaylist = useCallback(async (id: string, songIds: string[]) => {
    const res = await api.put(`/playlists/${id}/reorder`, { order: songIds });
    const updated = res.data;
    setPlaylists((prev) => {
      const next = prev.map((p) => {
        if (p.id !== id) return p;
        if (updated && updated.id && Array.isArray(updated.songs)) {
          return updated;
        }
        const songMap = new Map((p.songs || []).map((s) => [s.id, s]));
        const reordered = songIds.map((sid) => songMap.get(sid)).filter(Boolean) as Song[];
        return {
          ...p,
          songs: reordered,
        };
      });
      setUserScopedCache(currentUserId, "playlists", next);
      return next;
    });
    return updated && updated.id ? updated : { id, success: true };
  }, [currentUserId]);

  const clearHistory = useCallback(async () => {
    await api.delete("/history");
    setHistory([]);
    setUserScopedCache(currentUserId, "history", []);
    toast.success("History cleared");
  }, [currentUserId]);

  const removeHistoryEntry = useCallback(async (entryId: string) => {
    await api.delete(`/history/${entryId}`);
    setHistory((prev) => {
      const next = prev.filter((e) => e.id !== entryId);
      setUserScopedCache(currentUserId, "history", next);
      return next;
    });
  }, [currentUserId]);

  const updateSettings = useCallback(async (updates: Partial<UserSettings>) => {
    setSettings((prev: any) => {
      const merged = { ...prev, ...updates };
      setUserScopedCache(currentUserId, "settings", merged);
      return merged;
    });
    try {
      await api.put("/settings", updates);
    } catch {}
  }, [currentUserId]);

  const addHistoryEntry = useCallback(
    (song: Song) => {
      if (!song) return;
      const newEntry: HistoryItem = {
        id: "hist_" + (song.id || Date.now()) + "_" + Math.random().toString(36).slice(2, 7),
        user_id: user?.userId || "",
        song,
        played_at: new Date().toISOString(),
      };
      setHistory((prev) => {
        const next = [newEntry, ...prev].slice(0, 500);
        setUserScopedCache(currentUserId, "history", next);
        return next;
      });
    },
    [user, currentUserId]
  );

  const addUpload = useCallback((song: Song) => {
    setUploads((prev) => {
      const next = [song, ...prev];
      setUserScopedCache(currentUserId, "uploads", next);
      return next;
    });
  }, [currentUserId]);

  const deleteUpload = useCallback(async (id: string) => {
    await api.delete(`/uploads/${id}`);
    setUploads((prev) => {
      const next = prev.filter((u) => u.id !== id);
      setUserScopedCache(currentUserId, "uploads", next);
      return next;
    });
    toast.success("Upload removed");
  }, [currentUserId]);

  return (
    <DataContext.Provider
      value={{
        favorites,
        playlists,
        history,
        uploads,
        settings,
        followedArtists,
        dataLoading,
        isFavorite,
        toggleFavorite,
        createPlaylist,
        updatePlaylist,
        deletePlaylist,
        addToPlaylist,
        removeFromPlaylist,
        reorderPlaylist,
        clearHistory,
        removeHistoryEntry,
        refreshHistory,
        addHistoryEntry,
        updateSettings,
        addUpload,
        deleteUpload,
        refreshAll,
        isFollowingArtist,
        toggleFollowArtist,
      }}
    >
      {children}
    </DataContext.Provider>
  );
}
