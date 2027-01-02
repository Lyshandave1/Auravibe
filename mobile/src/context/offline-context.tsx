import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { API_URL, api, resolveUrl } from "@/lib/api";
import {
  clearOfflineTracks,
  deleteOfflineTrack,
  ensureOfflineDir,
  getAllOfflineRecordsSync,
  getOfflineRecordSync,
  initOfflineDb,
  OFFLINE_DIR,
  offlineRecordToSong,
  OfflineTrackRecord,
  upsertOfflineTrack,
} from "@/lib/offline-db";
import type { LyricsResponse, Song } from "@/types/api";

const MAX_AUTO_CACHE_SONGS = 30;
const MAX_AUTO_CACHE_BYTES = 250 * 1024 * 1024; // 250 MB cap for automatic offline cache
const MIN_VALID_AUDIO_BYTES = 40 * 1024; // Reject < 40KB error/HTML payloads

function safeFileKey(id: string | number): string {
  return String(id).replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
}

function isUserUploadTrack(song: Song): boolean {
  const url = String(song.audioUrl || "");
  if (!url) return false;
  if (/itunes\.apple\.com|mzstatic\.com|dzcdn\.net|deezer\.com/i.test(url)) return false;
  return Boolean(song.source === "upload" || url.includes("/uploads/"));
}

function buildDownloadStreamUrl(song: Song, videoId = "cloudmaster"): string {
  if (isUserUploadTrack(song)) {
    const resolved = resolveUrl(song.audioUrl);
    if (resolved && /^https?:\/\//i.test(resolved)) return resolved;
  }
  const params = new URLSearchParams({
    title: song.title || "",
    artist: song.artist || "",
    duration: String(Math.round(song.duration || 0)),
    album: song.album || "",
  });
  return `${API_URL}/music/stream/${encodeURIComponent(videoId)}?${params.toString()}`;
}

function isLikelyTruncatedPreview(fileSize: number, durationSec: number): boolean {
  if (fileSize < MIN_VALID_AUDIO_BYTES) return true;
  // Real full-length streams (YouTube 128kbps AAC, JioSaavn/NetEase 160-320kbps) are >= 16KB/sec.
  // Reject any 30s preview (~480-950KB) or truncated half-stream (< 9KB/sec for >= 60s tracks).
  if (durationSec >= 60 && fileSize < Math.round(durationSec * 9000)) {
    return true;
  }
  return false;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

interface OfflineContextValue {
  downloads: OfflineTrackRecord[];
  downloadedSongs: Song[];
  activeDownloadSongs: Song[];
  autoCachedCount: number;
  totalBytes: number;
  manualBytes: number;
  downloadedIds: Set<string>;
  offlineReadyIds: Set<string>;
  downloadingMap: Record<string, number>;
  downloadSong: (song: Song, isManual?: boolean) => Promise<boolean>;
  downloadPlaylist: (songs: Song[]) => Promise<void>;
  removePlaylistDownloads: (songs: Song[]) => Promise<void>;
  removeDownload: (songId: string) => Promise<void>;
  clearManualDownloads: () => Promise<void>;
  clearAllOffline: () => Promise<void>;
}

const OfflineContext = createContext<OfflineContextValue | null>(null);

export function OfflineProvider({ children }: { children: React.ReactNode }) {
  const [records, setRecords] = useState<OfflineTrackRecord[]>(() => getAllOfflineRecordsSync());
  const [downloadingMap, setDownloadingMap] = useState<Record<string, number>>({});
  const [activeDownloadSongs, setActiveDownloadSongs] = useState<Song[]>([]);
  const inFlightRef = useRef<Set<string>>(new Set());
  const pendingPromoteManualRef = useRef<Set<string>>(new Set());

  const clearDownloadingIndicator = useCallback((id: string) => {
    setDownloadingMap((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setActiveDownloadSongs((prev) =>
      prev.some((s) => String(s.id) === id) ? prev.filter((s) => String(s.id) !== id) : prev
    );
  }, []);

  const syncRecordsState = useCallback(() => {
    setRecords(getAllOfflineRecordsSync());
  }, []);

  useEffect(() => {
    initOfflineDb().then(() => {
      syncRecordsState();
    });
  }, [syncRecordsState]);

  const pruneAutoCacheIfNeeded = useCallback(async () => {
    const all = getAllOfflineRecordsSync();
    const autoList = all.filter((r) => !r.isManual); // newest first
    let totalAutoBytes = autoList.reduce((acc, r) => acc + (r.fileSize || 0), 0);
    if (autoList.length <= MAX_AUTO_CACHE_SONGS && totalAutoBytes <= MAX_AUTO_CACHE_BYTES) {
      return;
    }
    // Evict oldest auto-cached tracks first (never touch manual downloads!)
    const oldestFirst = [...autoList].reverse();
    let remainingCount = autoList.length;
    for (const rec of oldestFirst) {
      if (remainingCount <= MAX_AUTO_CACHE_SONGS && totalAutoBytes <= MAX_AUTO_CACHE_BYTES) {
        break;
      }
      await deleteOfflineTrack(rec.id);
      remainingCount -= 1;
      totalAutoBytes -= rec.fileSize || 0;
    }
  }, []);

  const downloadSong = useCallback(
    async (song: Song, isManual = true): Promise<boolean> => {
      if (Platform.OS === "web" || !song?.id || !song.title) return false;
      const id = String(song.id);

      // Instant 0ms promotion if already auto-cached on disk and user taps Download!
      const existing = getOfflineRecordSync(id);
      if (existing?.localAudioUri) {
        const info = await FileSystem.getInfoAsync(existing.localAudioUri).catch(() => ({
          exists: false,
        }));
        if (info.exists) {
          if (isManual && !existing.isManual) {
            await upsertOfflineTrack({
              ...existing,
              isManual: true,
              downloadedAt: Date.now(),
            });
            syncRecordsState();
          }
          clearDownloadingIndicator(id);
          return true;
        }
      }

      if (inFlightRef.current.has(id)) {
        if (isManual) {
          pendingPromoteManualRef.current.add(id);
          setDownloadingMap((prev) => (id in prev ? prev : { ...prev, [id]: 1 }));
          setActiveDownloadSongs((prev) =>
            prev.some((s) => String(s.id) === id) ? prev : [song, ...prev]
          );
        }
        return false;
      }
      inFlightRef.current.add(id);

      if (isManual) {
        setDownloadingMap((prev) => (id in prev ? prev : { ...prev, [id]: 1 }));
        setActiveDownloadSongs((prev) =>
          prev.some((s) => String(s.id) === id) ? prev : [song, ...prev]
        );
      }

      try {
        await ensureOfflineDir();
        const key = safeFileKey(id);
        const audioDest = `${OFFLINE_DIR}audio_${key}.m4a`;
        const coverDest = `${OFFLINE_DIR}cover_${key}.webp`;
        const targetDur = Number(song.duration || 0);

        const tryDownloadFromUrl = async (url: string): Promise<number> => {
          const result = await FileSystem.downloadAsync(url, audioDest);
          if (!result || (result.status && result.status >= 400)) {
            console.warn("[Offline] Download HTTP failed:", result?.status, url);
            await FileSystem.deleteAsync(audioDest, { idempotent: true }).catch(() => {});
            return 0;
          }

          const fileInfo = await FileSystem.getInfoAsync(audioDest);
          const size = fileInfo.exists && "size" in fileInfo ? Number(fileInfo.size || 0) : 0;

          // Verify 100% of declared Content-Length bytes arrived (rejects mid-transfer socket drops / cut-off tracks!)
          const headers = result.headers || {};
          const clKey = Object.keys(headers).find((k) => k.toLowerCase() === "content-length");
          const declaredLen = clKey ? parseInt(String(headers[clKey] || "0"), 10) || 0 : 0;
          if (declaredLen > MIN_VALID_AUDIO_BYTES && size < Math.floor(declaredLen * 0.99)) {
            console.warn(
              "[Offline] Rejected incomplete transfer:",
              size,
              "of",
              declaredLen,
              "bytes"
            );
            await FileSystem.deleteAsync(audioDest, { idempotent: true }).catch(() => {});
            return 0;
          }

          if (!fileInfo.exists || isLikelyTruncatedPreview(size, targetDur)) {
            console.warn("[Offline] Rejected truncated/preview download:", size, "bytes for dur", targetDur);
            await FileSystem.deleteAsync(audioDest, { idempotent: true }).catch(() => {});
            return 0;
          }
          return size;
        };

        let fileSize = await tryDownloadFromUrl(buildDownloadStreamUrl(song, "cloudmaster"));

        // Fallback: resolve canonical YouTube videoId for full-length stream if cloudmaster failed
        if (fileSize <= 0 && !isUserUploadTrack(song)) {
          try {
            const ytRes = await api.get("/music/youtube", {
              params: {
                title: song.title,
                artist: song.artist,
                album: song.album || "",
                duration: Math.round(targetDur),
              },
              timeout: 8000,
            });
            const ytId =
              (Array.isArray(ytRes.data?.ids) && ytRes.data.ids[0]) || ytRes.data?.videoId || "";
            if (ytId) {
              fileSize = await tryDownloadFromUrl(buildDownloadStreamUrl(song, ytId));
            }
          } catch {}
        }

        if (fileSize <= 0) {
          return false;
        }

        // Download compact 300x300 WebP cover + synced lyrics in parallel (non-fatal)
        const coverRemote = resolveUrl(song.coverUrl, "card");
        const [localCoverUri, lyricsJson] = await Promise.all([
          coverRemote
            ? FileSystem.downloadAsync(coverRemote, coverDest)
                .then((r) => (r && (!r.status || r.status < 400) ? coverDest : ""))
                .catch(() => "")
            : Promise.resolve(""),
          api
            .get<LyricsResponse>("/lyrics", {
              params: {
                title: song.title,
                artist: song.artist,
                album: song.album || "",
                duration: Math.round(song.duration || 0),
              },
              timeout: 6000,
            })
            .then((res) => (res.data?.found ? JSON.stringify(res.data) : ""))
            .catch(() => ""),
        ]);

        const finalManual = isManual || pendingPromoteManualRef.current.has(id);
        await upsertOfflineTrack({
          id,
          title: song.title,
          artist: song.artist,
          album: song.album || "",
          duration: Number(song.duration || 0),
          coverUrl: song.coverUrl || "",
          localAudioUri: audioDest,
          localCoverUri,
          lyricsJson,
          fileSize,
          isManual: finalManual,
          downloadedAt: Date.now(),
        });

        if (!finalManual) {
          await pruneAutoCacheIfNeeded();
        }
        syncRecordsState();
        return true;
      } catch {
        return false;
      } finally {
        inFlightRef.current.delete(id);
        pendingPromoteManualRef.current.delete(id);
        clearDownloadingIndicator(id);
      }
    },
    [clearDownloadingIndicator, pruneAutoCacheIfNeeded, syncRecordsState]
  );

  const downloadPlaylist = useCallback(
    async (songs: Song[]) => {
      const pending = songs.filter((s) => {
        if (!s?.id) return false;
        const existing = getOfflineRecordSync(s.id);
        return !existing?.isManual;
      });
      if (pending.length === 0) return;

      // Mark all pending songs immediately so Playlist & Downloads tab show smooth instant feedback
      setDownloadingMap((prev) => {
        const next = { ...prev };
        for (const s of pending) {
          const sid = String(s.id);
          if (!(sid in next)) next[sid] = 0.05;
        }
        return next;
      });
      setActiveDownloadSongs((prev) => {
        const existingIds = new Set(prev.map((x) => String(x.id)));
        const additions = pending.filter((s) => !existingIds.has(String(s.id)));
        return additions.length > 0 ? [...additions, ...prev] : prev;
      });

      // Download in parallel batches of 3 for fast playlist offline saves
      for (let i = 0; i < pending.length; i += 3) {
        const batch = pending.slice(i, i + 3);
        await Promise.allSettled(batch.map((s) => downloadSong(s, true)));
      }
    },
    [downloadSong]
  );

  const removePlaylistDownloads = useCallback(
    async (songs: Song[]) => {
      for (const s of songs) {
        if (!s?.id) continue;
        await deleteOfflineTrack(String(s.id));
      }
      syncRecordsState();
    },
    [syncRecordsState]
  );

  const removeDownload = useCallback(
    async (songId: string) => {
      await deleteOfflineTrack(songId);
      syncRecordsState();
    },
    [syncRecordsState]
  );

  const clearManualDownloads = useCallback(async () => {
    await clearOfflineTracks(true);
    syncRecordsState();
  }, [syncRecordsState]);

  const clearAllOffline = useCallback(async () => {
    await clearOfflineTracks(false);
    syncRecordsState();
  }, [syncRecordsState]);

  const value = useMemo<OfflineContextValue>(() => {
    const downloads = records.filter((r) => r.isManual);
    const downloadedSongs = downloads.map(offlineRecordToSong);
    const autoCachedCount = records.length - downloads.length;
    const totalBytes = records.reduce((acc, r) => acc + (r.fileSize || 0), 0);
    const manualBytes = downloads.reduce((acc, r) => acc + (r.fileSize || 0), 0);
    const downloadedIds = new Set(downloads.map((r) => r.id));
    const offlineReadyIds = new Set(records.map((r) => r.id));

    return {
      downloads,
      downloadedSongs,
      activeDownloadSongs,
      autoCachedCount,
      totalBytes,
      manualBytes,
      downloadedIds,
      offlineReadyIds,
      downloadingMap,
      downloadSong,
      downloadPlaylist,
      removePlaylistDownloads,
      removeDownload,
      clearManualDownloads,
      clearAllOffline,
    };
  }, [
    records,
    activeDownloadSongs,
    downloadingMap,
    downloadSong,
    downloadPlaylist,
    removePlaylistDownloads,
    removeDownload,
    clearManualDownloads,
    clearAllOffline,
  ]);

  return <OfflineContext.Provider value={value}>{children}</OfflineContext.Provider>;
}

export function useOffline(): OfflineContextValue {
  const ctx = useContext(OfflineContext);
  if (!ctx) {
    throw new Error("useOffline must be used within OfflineProvider");
  }
  return ctx;
}
