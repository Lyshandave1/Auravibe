import { createContext, useContext, useState, useEffect, useCallback, useMemo } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useUI } from "@/context/UIContext";
import { toast } from "sonner";

const DataContext = createContext(null);
export const useData = () => useContext(DataContext);

export function DataProvider({ children }) {
  const { user } = useAuth();
  const { promptSignIn } = useUI();
  const [favorites, setFavorites] = useState([]);
  const [playlists, setPlaylists] = useState([]);
  const [history, setHistory] = useState([]);
  const [uploads, setUploads] = useState([]);
  const [settings, setSettings] = useState(null);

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
        api.get("/favorites"), api.get("/playlists"), api.get("/history"),
        api.get("/uploads"), api.get("/settings"),
      ]);
      setFavorites(f.data || []);
      setPlaylists(p.data || []);
      setHistory(h.data || []);
      setUploads(u.data || []);
      setSettings(s.data || null);
    } catch { /* noop */ }
  }, [user]);

  useEffect(() => { 
    refreshAll(); 
  }, [user, refreshAll]);

  const refreshHistory = useCallback(async () => {
    try { const h = await api.get("/history"); setHistory(h.data); } catch { /* noop */ }
  }, []);

  const isFavorite = useCallback((id) => favoriteIds.has(id), [favoriteIds]);

  const toggleFavorite = useCallback(async (song) => {
    if (!user) { promptSignIn(); return; }
    const wasFav = favoriteIds.has(song.id);
    setFavorites((prev) => wasFav ? prev.filter((s) => s.id !== song.id) : [song, ...prev]);
    try {
      await api.post("/favorites/toggle", song);
    } catch {
      setFavorites((prev) => wasFav ? [song, ...prev] : prev.filter((s) => s.id !== song.id));
    }
  }, [favoriteIds, user, promptSignIn]);

  const createPlaylist = useCallback(async (name, description) => {
    const res = await api.post("/playlists", { name, description });
    setPlaylists((prev) => [res.data, ...prev]);
    toast.success("Playlist created", { description: name });
    return res.data;
  }, []);

  const updatePlaylist = useCallback(async (id, updates) => {
    const res = await api.put(`/playlists/${id}`, updates);
    setPlaylists((prev) => prev.map((p) => (p.id === id ? res.data : p)));
    toast.success("Playlist updated");
    return res.data;
  }, []);

  const deletePlaylist = useCallback(async (id) => {
    await api.delete(`/playlists/${id}`);
    setPlaylists((prev) => prev.filter((p) => p.id !== id));
    toast.success("Playlist deleted");
  }, []);

  const addToPlaylist = useCallback(async (id, song) => {
    const res = await api.post(`/playlists/${id}/songs`, song);
    setPlaylists((prev) => prev.map((p) => (p.id === id ? res.data : p)));
    toast.success("Added to playlist", { description: song.title });
    return res.data;
  }, []);

  const removeFromPlaylist = useCallback(async (id, songId) => {
    const res = await api.delete(`/playlists/${id}/songs/${songId}`);
    setPlaylists((prev) => prev.map((p) => (p.id === id ? res.data : p)));
    toast.success("Removed from playlist");
    return res.data;
  }, []);

  const reorderPlaylist = useCallback(async (id, order) => {
    const res = await api.put(`/playlists/${id}/reorder`, { order });
    setPlaylists((prev) => prev.map((p) => (p.id === id ? res.data : p)));
    return res.data;
  }, []);

  const clearHistory = useCallback(async () => {
    await api.delete("/history");
    setHistory([]);
    toast.success("History cleared");
  }, []);

  const removeHistoryEntry = useCallback(async (entryId) => {
    await api.delete(`/history/${entryId}`);
    setHistory((prev) => prev.filter((e) => e.id !== entryId));
  }, []);

  const updateSettings = useCallback(async (updates) => {
    setSettings((prev) => ({ ...prev, ...updates }));
    try { await api.put("/settings", updates); } catch { /* noop */ }
  }, []);

  const addHistoryEntry = useCallback((song) => {
    if (!song) return;
    const newEntry = {
      id: "hist_" + (song.id || Date.now()),
      song,
      played_at: new Date().toISOString(),
    };
    setHistory((prev) => [newEntry, ...prev.filter((h) => h.song?.id !== song.id)]);
  }, []);

  const addUpload = useCallback((song) => {
    setUploads((prev) => [song, ...prev]);
  }, []);

  const deleteUpload = useCallback(async (id) => {
    await api.delete(`/uploads/${id}`);
    setUploads((prev) => prev.filter((u) => u.id !== id));
    toast.success("Upload removed");
  }, []);

  return (
    <DataContext.Provider value={{
      favorites, playlists, history, uploads, settings,
      isFavorite, toggleFavorite, createPlaylist, updatePlaylist, deletePlaylist,
      addToPlaylist, removeFromPlaylist, reorderPlaylist,
      clearHistory, removeHistoryEntry, refreshHistory, addHistoryEntry, updateSettings,
      addUpload, deleteUpload, refreshAll,
    }}>
      {children}
    </DataContext.Provider>
  );
}
