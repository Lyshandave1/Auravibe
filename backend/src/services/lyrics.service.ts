import axios from "axios";
import { db } from "../db/index.js";
import { lyricsCache } from "../db/schema.js";
import { eq } from "drizzle-orm";
import { LyricsResponse, SyncedLyricLine } from "../types.js";

export function parseLrc(lrcText: string): SyncedLyricLine[] {
  if (!lrcText) return [];
  const lines = lrcText.split("\n");
  const synced: SyncedLyricLine[] = [];
  const timeRegex = /\[(\d{2}):(\d{2})\.?(\d{2,3})?\]/g;
  const offsetRegex = /\[offset:\s*([+-]?\d+)\s*\]/i;

  let offsetSec = 0;
  for (const line of lines) {
    const offMatch = line.match(offsetRegex);
    if (offMatch) {
      const ms = parseInt(offMatch[1], 10);
      if (!isNaN(ms)) {
        offsetSec = ms / 1000;
      }
      break;
    }
  }

  for (const line of lines) {
    const trimmed = line.trim();
    if (
      !trimmed ||
      trimmed.startsWith("[offset:") ||
      trimmed.startsWith("[ti:") ||
      trimmed.startsWith("[ar:") ||
      trimmed.startsWith("[al:")
    ) {
      continue;
    }

    let match;
    const timestamps: number[] = [];
    timeRegex.lastIndex = 0;
    while ((match = timeRegex.exec(trimmed)) !== null) {
      const min = parseInt(match[1], 10);
      const sec = parseInt(match[2], 10);
      const frac = match[3]
        ? match[3].length === 2
          ? parseInt(match[3], 10) * 10
          : parseInt(match[3], 10)
        : 0;
      const t = Math.max(0, min * 60 + sec + frac / 1000 + offsetSec);
      timestamps.push(t);
    }

    const text = trimmed.replace(/\[\d{2}:\d{2}\.?\d{0,3}\]/g, "").trim();
    if (!text) continue;

    for (const time of timestamps) {
      synced.push({ time, t: time, text } as any);
    }
  }

  synced.sort((a, b) => a.time - b.time);
  return synced;
}

export async function fetchLyrics(
  title: string,
  artist: string,
  duration = 0,
  refresh = false
): Promise<LyricsResponse> {
  const key = `${artist}|${title}`.toLowerCase().trim();

  if (!refresh) {
    try {
      const cached = await db.query.lyricsCache.findFirst({
        where: eq(lyricsCache.key, key),
      });
      if (cached) {
        return {
          found: cached.found,
          synced: (cached.synced as SyncedLyricLine[]) || [],
          plain: cached.plain || "",
          source: "cache",
          cached: true,
        };
      }
    } catch {
      // Proceed to API on cache read error
    }
  }

  try {
    // 1. Try exact match on lrclib.net
    let res = await axios
      .get("https://lrclib.net/api/get", {
        params: {
          track_name: title,
          artist_name: artist,
          duration: duration > 0 ? duration : undefined,
        },
        timeout: 8000,
      })
      .catch(() => null);

    // 2. If exact match fails, try search and rank by duration & synced status
    if (!res || !res.data) {
      const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]/g, "").trim();
      const cleanArtist = artist.replace(/\s*(&|feat\.?|ft\.?|with|,|x).*$/i, "").trim();
      const searchRes = await axios
        .get("https://lrclib.net/api/search", {
          params: { q: `${cleanArtist} ${cleanTitle}` },
          timeout: 8000,
        })
        .catch(() => null);

      if (searchRes?.data && Array.isArray(searchRes.data) && searchRes.data.length > 0) {
        const ranked = searchRes.data
          .map((item: any) => {
            let score = 0;
            if (item.syncedLyrics) score += 200; // Prioritize synchronized lyrics!
            if (item.plainLyrics) score += 30;

            const lowerItemArtist = (item.artistName || "").toLowerCase();
            const lowerItemTitle = (item.trackName || "").toLowerCase();
            const targetArtist = cleanArtist.toLowerCase();
            const targetTitle = cleanTitle.toLowerCase();

            if (lowerItemArtist === targetArtist) score += 80;
            else if (
              lowerItemArtist.includes(targetArtist) ||
              targetArtist.includes(lowerItemArtist)
            )
              score += 40;

            if (lowerItemTitle === targetTitle) score += 60;
            else if (lowerItemTitle.includes(targetTitle) || targetTitle.includes(lowerItemTitle))
              score += 30;

            // Duration closeness check
            if (duration > 0 && item.duration > 0) {
              const diff = Math.abs(item.duration - duration);
              if (diff <= 1) score += 150;
              else if (diff <= 3) score += 100;
              else if (diff <= 6) score += 50;
              else if (diff > 10) score -= Math.min(100, diff * 5);
            }

            return { item, score };
          })
          .sort((a: any, b: any) => b.score - a.score);

        if (ranked[0] && ranked[0].score > 0) {
          res = { data: ranked[0].item } as any;
        }
      }
    }

    if (res?.data) {
      const data = res.data;
      const syncedLrc = data.syncedLyrics ? parseLrc(data.syncedLyrics) : [];
      const plain = data.plainLyrics || "";
      const found = syncedLrc.length > 0 || plain.length > 0;

      const result: LyricsResponse = {
        found,
        synced: syncedLrc,
        plain,
        source: "lrclib",
        cached: false,
      };

      // Cache result in PostgreSQL
      try {
        const expireAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days
        await db
          .insert(lyricsCache)
          .values({
            key,
            synced: syncedLrc,
            plain,
            found,
            expireAt,
          })
          .onConflictDoUpdate({
            target: lyricsCache.key,
            set: { synced: syncedLrc, plain, found, expireAt },
          });
      } catch {
        // Ignore cache write error
      }

      return result;
    }
  } catch (error) {
    console.error("Lyrics fetch error:", error);
  }

  return {
    found: false,
    synced: [],
    plain: "",
    source: "none",
    cached: false,
  };
}
