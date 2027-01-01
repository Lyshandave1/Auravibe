import { api } from "@/lib/api";
import { Song } from "@/types";

const PREWARM_TTL_MS = 15 * 60 * 1000;
const DIRECT_SOURCES = new Set(["upload", "audius", "jamendo", "navidrome"]);
const prewarmedTracksMap = new Map<string, number>();

/**
 * Deduplicated background audio pre-warmer for Desktop web modules.
 * Resolves visible songs into backend RAM (15m TTL, bounded at 200 keys)
 * so clicking Play on any visible song starts audio in ~9ms.
 */
export function prewarmDesktopTracks(songs: Song[] | undefined | null, limit = 10): void {
  if (!Array.isArray(songs) || songs.length === 0) return;

  const now = Date.now();
  const fresh: { title: string; artist: string; album: string; duration: number }[] = [];

  for (const s of songs) {
    if (!s?.title || !s?.artist) continue;
    if (s.source && DIRECT_SOURCES.has(s.source)) continue;
    const key = `${s.title.toLowerCase().trim()}::${s.artist.toLowerCase().trim()}`;
    const prev = prewarmedTracksMap.get(key);
    if (prev && now - prev < PREWARM_TTL_MS) continue;
    prewarmedTracksMap.set(key, now);
    fresh.push({
      title: s.title,
      artist: s.artist,
      album: s.album || "",
      duration: Math.round(Number(s.duration || 0)),
    });
    if (fresh.length >= limit) break;
  }

  while (prewarmedTracksMap.size > 200) {
    const oldest = prewarmedTracksMap.keys().next().value;
    if (!oldest) break;
    prewarmedTracksMap.delete(oldest);
  }

  if (fresh.length === 0) return;
  api.post("/music/prewarm", { tracks: fresh }).catch(() => {});
}
