import { Platform } from "react-native";
import * as SQLite from "expo-sqlite";
import * as FileSystem from "expo-file-system/legacy";
import type { LyricsResponse, Song } from "@/types/api";

export interface OfflineTrackRecord {
  id: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  coverUrl: string;
  localAudioUri: string;
  localCoverUri: string;
  lyricsJson: string;
  fileSize: number;
  isManual: boolean;
  downloadedAt: number;
}

export const OFFLINE_DIR = `${FileSystem.documentDirectory || ""}offline/`;

// Synchronous 0ms RAM mirror of SQLite downloaded_songs table
const offlineMap = new Map<string, OfflineTrackRecord>();
const lyricsParsedCache = new Map<string, LyricsResponse>();

let dbInstance: any = null;
let initPromise: Promise<void> | null = null;

async function getDb(): Promise<SQLite.SQLiteDatabase | null> {
  if (Platform.OS === "web") return null;
  if (dbInstance) return dbInstance;
  try {
    dbInstance = await SQLite.openDatabaseAsync("auravibe_offline.db");
    await dbInstance.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS downloaded_songs (
        id TEXT PRIMARY KEY NOT NULL,
        title TEXT NOT NULL,
        artist TEXT NOT NULL,
        album TEXT DEFAULT '',
        duration REAL DEFAULT 0,
        cover_url TEXT DEFAULT '',
        local_audio_uri TEXT NOT NULL,
        local_cover_uri TEXT DEFAULT '',
        lyrics_json TEXT DEFAULT '',
        file_size INTEGER DEFAULT 0,
        is_manual INTEGER DEFAULT 1,
        downloaded_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_dl_manual_date ON downloaded_songs(is_manual, downloaded_at DESC);
    `);
    return dbInstance;
  } catch {
    return null;
  }
}

export async function ensureOfflineDir(): Promise<void> {
  if (Platform.OS === "web" || !OFFLINE_DIR) return;
  try {
    const info = await FileSystem.getInfoAsync(OFFLINE_DIR);
    if (!info.exists) {
      await FileSystem.makeDirectoryAsync(OFFLINE_DIR, { intermediates: true });
    }
  } catch {}
}

function rowToRecord(row: any): OfflineTrackRecord {
  return {
    id: String(row.id),
    title: String(row.title || ""),
    artist: String(row.artist || ""),
    album: String(row.album || ""),
    duration: Number(row.duration || 0),
    coverUrl: String(row.cover_url || ""),
    localAudioUri: String(row.local_audio_uri || ""),
    localCoverUri: String(row.local_cover_uri || ""),
    lyricsJson: String(row.lyrics_json || ""),
    fileSize: Number(row.file_size || 0),
    isManual: Number(row.is_manual || 0) === 1,
    downloadedAt: Number(row.downloaded_at || 0),
  };
}

export async function initOfflineDb(): Promise<OfflineTrackRecord[]> {
  if (initPromise) {
    await initPromise;
    return Array.from(offlineMap.values());
  }

  initPromise = (async () => {
    await ensureOfflineDir();
    const db = await getDb();
    if (!db) return;

    try {
      const rows: any[] = await db.getAllAsync(
        `SELECT * FROM downloaded_songs ORDER BY downloaded_at DESC`
      );
      offlineMap.clear();
      lyricsParsedCache.clear();

      const missingIds: string[] = [];
      for (const row of rows) {
        const rec = rowToRecord(row);
        if (!rec.localAudioUri) {
          missingIds.push(rec.id);
          continue;
        }
        try {
          const info = await FileSystem.getInfoAsync(rec.localAudioUri);
          const actualSize = info.exists && "size" in info ? Number(info.size || 0) : rec.fileSize;
          // Auto-purge any legacy 30-second preview or truncated downloads (< 9KB/sec for >= 60s songs)
          const isBadPreview =
            rec.duration >= 60 && actualSize > 0 && actualSize < Math.round(rec.duration * 9000);
          if (info.exists && !isBadPreview) {
            offlineMap.set(rec.id, rec);
          } else {
            missingIds.push(rec.id);
            FileSystem.deleteAsync(rec.localAudioUri, { idempotent: true }).catch(() => {});
            if (rec.localCoverUri) {
              FileSystem.deleteAsync(rec.localCoverUri, { idempotent: true }).catch(() => {});
            }
          }
        } catch {
          offlineMap.set(rec.id, rec);
        }
      }

      if (missingIds.length > 0) {
        for (const mid of missingIds) {
          await db.runAsync(`DELETE FROM downloaded_songs WHERE id = ?`, [mid]).catch(() => {});
        }
      }
    } catch {}
  })();

  await initPromise;
  return Array.from(offlineMap.values());
}

export async function upsertOfflineTrack(rec: OfflineTrackRecord): Promise<void> {
  offlineMap.set(rec.id, rec);
  lyricsParsedCache.delete(rec.id);
  const db = await getDb();
  if (!db) return;
  try {
    await db.runAsync(
      `INSERT INTO downloaded_songs (
        id, title, artist, album, duration, cover_url,
        local_audio_uri, local_cover_uri, lyrics_json,
        file_size, is_manual, downloaded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        artist = excluded.artist,
        album = excluded.album,
        duration = excluded.duration,
        cover_url = excluded.cover_url,
        local_audio_uri = excluded.local_audio_uri,
        local_cover_uri = excluded.local_cover_uri,
        lyrics_json = CASE WHEN excluded.lyrics_json != '' THEN excluded.lyrics_json ELSE downloaded_songs.lyrics_json END,
        file_size = excluded.file_size,
        is_manual = MAX(downloaded_songs.is_manual, excluded.is_manual),
        downloaded_at = excluded.downloaded_at`,
      [
        rec.id,
        rec.title,
        rec.artist,
        rec.album,
        rec.duration,
        rec.coverUrl,
        rec.localAudioUri,
        rec.localCoverUri,
        rec.lyricsJson,
        rec.fileSize,
        rec.isManual ? 1 : 0,
        rec.downloadedAt,
      ]
    );
  } catch {}
}

export async function updateOfflineTrackLyrics(songId: string, lyrics: LyricsResponse): Promise<void> {
  const id = String(songId);
  const existing = offlineMap.get(id);
  if (!existing) return;
  try {
    const json = JSON.stringify(lyrics);
    existing.lyricsJson = json;
    lyricsParsedCache.set(id, lyrics);
    const db = await getDb();
    if (db) {
      await db.runAsync(`UPDATE downloaded_songs SET lyrics_json = ? WHERE id = ?`, [json, id]);
    }
  } catch {}
}

export async function deleteOfflineTrack(songId: string): Promise<void> {
  const id = String(songId);
  const existing = offlineMap.get(id);
  offlineMap.delete(id);
  lyricsParsedCache.delete(id);

  if (existing?.localAudioUri) {
    FileSystem.deleteAsync(existing.localAudioUri, { idempotent: true }).catch(() => {});
  }
  if (existing?.localCoverUri) {
    FileSystem.deleteAsync(existing.localCoverUri, { idempotent: true }).catch(() => {});
  }

  const db = await getDb();
  if (!db) return;
  try {
    await db.runAsync(`DELETE FROM downloaded_songs WHERE id = ?`, [id]);
  } catch {}
}

export async function clearOfflineTracks(manualOnly = false): Promise<void> {
  const targets = Array.from(offlineMap.values()).filter((r) =>
    manualOnly ? r.isManual : true
  );
  for (const t of targets) {
    await deleteOfflineTrack(t.id);
  }
}

export function getAllOfflineRecordsSync(): OfflineTrackRecord[] {
  return Array.from(offlineMap.values()).sort((a, b) => b.downloadedAt - a.downloadedAt);
}

export function getOfflineRecordSync(songId?: string | number | null): OfflineTrackRecord | null {
  if (songId === undefined || songId === null) return null;
  return offlineMap.get(String(songId)) || null;
}

export function getOfflineAudioUriSync(songId?: string | number | null): string | null {
  const rec = getOfflineRecordSync(songId);
  return rec?.localAudioUri || null;
}

export function getOfflineCoverUriSync(songId?: string | number | null): string | null {
  const rec = getOfflineRecordSync(songId);
  return rec?.localCoverUri || null;
}

export function getOfflineLyricsSync(songId?: string | number | null): LyricsResponse | null {
  if (songId === undefined || songId === null) return null;
  const id = String(songId);
  const mem = lyricsParsedCache.get(id);
  if (mem) return mem;
  const rec = offlineMap.get(id);
  if (!rec?.lyricsJson) return null;
  try {
    const parsed = JSON.parse(rec.lyricsJson) as LyricsResponse;
    if (parsed?.found) {
      lyricsParsedCache.set(id, parsed);
      return parsed;
    }
  } catch {}
  return null;
}

export function offlineRecordToSong(rec: OfflineTrackRecord): Song {
  return {
    id: rec.id,
    title: rec.title,
    artist: rec.artist,
    album: rec.album || "",
    duration: rec.duration,
    coverUrl: rec.localCoverUri || rec.coverUrl,
    audioUrl: rec.localAudioUri,
  };
}
