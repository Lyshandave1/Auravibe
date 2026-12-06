import React, {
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

export interface DataContextType {
  favorites: Song[];
  playlists: Playlist[];
  history: HistoryItem[];
  uploads: Song[];
  settings: UserSettings | null;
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
}

const DataContext = createContext<DataContextType | null>(null);

export const useData = () => {
  const context = useContext(DataContext);
  if (!context) {
    throw new Error("useData must be used within a DataProvider");
  }
  return context;
};

export function DataProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { promptSignIn } = useUI();
  const [favorites, setFavorites] = useState<Song[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [uploads, setUploads] = useState<Song[]>([]);
  const [settings, setSettings] = useState<UserSettings | null>(null);

  const favoriteIds = useMemo(() => new Set(favorites.map((s) => s.id)), [favorites]);

  const refreshAll = useCallback(async () => {
    if (!user) {
      setFavorites([]);
      setPlaylists([]);
      setHistory([]);
      setUploads([]);
      setSettings(null);
      return;
    }
    try {
      const [f, p, h, u, s] = await Promise.all([
        api.get<Song[]>("/favorites"),
        api.get<Playlist[]>("/playlists"),
        api.get<HistoryItem[]>("/history"),
        api.get<Song[]>("/uploads"),
        api.get<UserSettings>("/settings"),
      ]);
      setFavorites(f.data || []);
      setPlaylists(p.data || []);
      setHistory(h.data || []);
      setUploads(u.data || []);
      setSettings(s.data || null);
      if (s.data) {
        try {
          localStorage.setItem("av_settings_cache", JSON.stringify(s.data));
        } catch {}
      }
    } catch {
      // Ignore network errors on background refresh
    }
  }, [user]);

  useEffect(() => {
    refreshAll();
  }, [user, refreshAll]);

  const refreshHistory = useCallback(async () => {
    try {
      const h = await api.get<HistoryItem[]>("/history");
      setHistory(h.data);
    } catch {}
  }, []);

  const isFavorite = useCallback((id: string) => favoriteIds.has(id), [favoriteIds]);

  const toggleFavorite = useCallback(
    async (song: Song) => {
      if (!user) {
        promptSignIn();
        return;
      }
      const wasFav = favoriteIds.has(song.id);
      setFavorites((prev) => (wasFav ? prev.filter((s) => s.id !== song.id) : [song, ...prev]));
      try {
        await api.post("/favorites/toggle", song);
      } catch {
        setFavorites((prev) => (wasFav ? [song, ...prev] : prev.filter((s) => s.id !== song.id)));
      }
    },
    [favoriteIds, promptSignIn, user]
  );

  const createPlaylist = useCallback(async (name: string, description = "") => {
    const res = await api.post<Playlist>("/playlists", { name, description });
    setPlaylists((prev) => [res.data, ...prev]);
    return res.data;
  }, []);

  const updatePlaylist = useCallback(async (id: string, updates: Partial<Playlist>) => {
    const res = await api.put<Playlist>(`/playlists/${id}`, updates);
    const updated = res.data;
    setPlaylists((prev) =>
      prev.map((p) => {
        if (p.id !== id) return p;
        if (updated && updated.id) {
          return {
            ...p,
            ...updated,
            songs: updated.songs || p.songs || [],
          };
        }
        return { ...p, ...updates };
      })
    );
    return res.data;
  }, []);

  const deletePlaylist = useCallback(async (id: string) => {
    await api.delete(`/playlists/${id}`);
    setPlaylists((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const addToPlaylist = useCallback(async (playlistId: string, song: Song) => {
    const res = await api.post(`/playlists/${playlistId}/songs`, song);
    const updated = res.data;
    setPlaylists((prev) =>
      prev.map((p) => {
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
      })
    );
    return updated && updated.id ? updated : { id: playlistId, songs: [song], success: true };
  }, []);

  const removeFromPlaylist = useCallback(async (playlistId: string, songId: string) => {
    const res = await api.delete(`/playlists/${playlistId}/songs/${songId}`);
    const updated = res.data;
    setPlaylists((prev) =>
      prev.map((p) => {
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
      })
    );
    return updated && updated.id ? updated : { id: playlistId, songs: [], success: true };
  }, []);

  const reorderPlaylist = useCallback(async (id: string, songIds: string[]) => {
    const res = await api.put(`/playlists/${id}/reorder`, { order: songIds });
    const updated = res.data;
    setPlaylists((prev) =>
      prev.map((p) => {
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
      })
    );
    return updated && updated.id ? updated : { id, success: true };
  }, []);

  const clearHistory = useCallback(async () => {
    await api.delete("/history");
    setHistory([]);
    toast.success("History cleared");
  }, []);

  const removeHistoryEntry = useCallback(async (entryId: string) => {
    await api.delete(`/history/${entryId}`);
    setHistory((prev) => prev.filter((e) => e.id !== entryId));
  }, []);

  const updateSettings = useCallback(async (updates: Partial<UserSettings>) => {
    setSettings((prev: any) => {
      const merged = { ...prev, ...updates };
      try {
        localStorage.setItem("av_settings_cache", JSON.stringify(merged));
      } catch {}
      return merged;
    });
    try {
      await api.put("/settings", updates);
    } catch {}
  }, []);

  const addHistoryEntry = useCallback(
    (song: Song) => {
      if (!song) return;
      const newEntry: HistoryItem = {
        id: "hist_" + (song.id || Date.now()) + "_" + Math.random().toString(36).slice(2, 7),
        user_id: user?.userId || "",
        song,
        played_at: new Date().toISOString(),
      };
      setHistory((prev) => [newEntry, ...prev].slice(0, 500));
    },
    [user]
  );

  const addUpload = useCallback((song: Song) => {
    setUploads((prev) => [song, ...prev]);
  }, []);

  const deleteUpload = useCallback(async (id: string) => {
    await api.delete(`/uploads/${id}`);
    setUploads((prev) => prev.filter((u) => u.id !== id));
    toast.success("Upload removed");
  }, []);

  return (
    <DataContext.Provider
      value={{
        favorites,
        playlists,
        history,
        uploads,
        settings,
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
      }}
    >
      {children}
    </DataContext.Provider>
  );
}
