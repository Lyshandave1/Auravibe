import axios from "axios";
import { db } from "../db/index.js";
import { lyricsCache } from "../db/schema.js";
import { eq } from "drizzle-orm";
import { LyricsResponse, SyncedLyricLine, SyncedLyricWord } from "../types.js";

function parseTimeTag(minStr: string, secStr: string, fracStr?: string, offsetSec = 0): number {
  const min = parseInt(minStr, 10);
  const sec = parseInt(secStr, 10);
  const frac = fracStr
    ? fracStr.length === 1
      ? parseInt(fracStr, 10) * 100
      : fracStr.length === 2
        ? parseInt(fracStr, 10) * 10
        : parseInt(fracStr, 10)
    : 0;
  return Math.max(0, min * 60 + sec + frac / 1000 + offsetSec);
}

export function parseLrc(lrcText: string): SyncedLyricLine[] {
  if (!lrcText) return [];
  const lines = lrcText.split("\n");
  const synced: SyncedLyricLine[] = [];
  const leadingTagsRegex = /^(?:\[\d{2}:\d{2}\.?\d{0,3}\])+/;
  const singleBracketRegex = /\[(\d{2}):(\d{2})\.?(\d{1,3})?\]/g;
  const wordTagRegex = /<(\d{2}):(\d{2})\.?(\d{1,3})?>([^<]*)/g;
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

    const leadingMatch = trimmed.match(leadingTagsRegex);
    if (!leadingMatch) continue;

    const leadingPart = leadingMatch[0];
    const bodyPart = trimmed.slice(leadingPart.length);

    let match;
    const timestamps: number[] = [];
    singleBracketRegex.lastIndex = 0;
    while ((match = singleBracketRegex.exec(leadingPart)) !== null) {
      timestamps.push(parseTimeTag(match[1], match[2], match[3], offsetSec));
    }

    // Parse inline Enhanced LRC word tags (<mm:ss.xx>word) if present
    let parsedWords: SyncedLyricWord[] | undefined;
    if (/<(\d{2}):(\d{2})\.?(\d{1,3})?>/.test(bodyPart)) {
      const rawWords: SyncedLyricWord[] = [];
      wordTagRegex.lastIndex = 0;
      let wMatch;
      while ((wMatch = wordTagRegex.exec(bodyPart)) !== null) {
        const wTime = parseTimeTag(wMatch[1], wMatch[2], wMatch[3], offsetSec);
        const wText = wMatch[4].trim();
        if (wText) {
          rawWords.push({ time: wTime, text: wText });
        } else if (rawWords.length > 0 && !rawWords[rawWords.length - 1].endTime) {
          rawWords[rawWords.length - 1].endTime = wTime;
        }
      }
      for (let i = 0; i < rawWords.length - 1; i++) {
        if (!rawWords[i].endTime) {
          rawWords[i].endTime = rawWords[i + 1].time;
        }
      }
      if (rawWords.length > 0) {
        parsedWords = rawWords;
      }
    }

    const text = bodyPart
      .replace(/<\d{2}:\d{2}\.?\d{0,3}>/g, " ")
      .replace(/\[\d{2}:\d{2}\.?\d{0,3}\]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!text) continue;

    for (const time of timestamps) {
      synced.push({
        time,
        t: time,
        text,
        ...(parsedWords && timestamps.length === 1 ? { words: parsedWords } : {}),
      } as any);
    }
  }

  synced.sort((a, b) => a.time - b.time);
  return synced;
}

function normalizeLyricTitle(str = ""): string {
  return str
    .replace(/\s*[\(\[].*?[\)\]]/g, "")
    .replace(/\s*(feat\.?|ft\.?).*$/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9\u00C0-\u024F\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function fetchLyrics(
  title: string,
  artist: string,
  duration = 0,
  refresh = false
): Promise<LyricsResponse> {
  const durBucket = duration > 0 ? Math.round(duration) : 0;
  const key = `v2:${artist}|${title}|${durBucket}`.toLowerCase().trim();

  if (!refresh) {
    try {
      const cached = await db.query.lyricsCache.findFirst({
        where: eq(lyricsCache.key, key),
      });
      if (cached) {
        const syncedArr = (cached.synced as SyncedLyricLine[]) || [];
        const savedLrcDur = Number(( syncedArr[0] as any)?.lrcDuration || 0);
        return {
          found: cached.found,
          synced: syncedArr,
          plain: cached.plain || "",
          ...(savedLrcDur > 0 ? { lrcDuration: savedLrcDur } : {}),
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

    const plainFallbackItem = res?.data && !res.data.syncedLyrics ? res.data : null;

    // 2. If exact match fails OR only returned plain lyrics, search and rank by synced status & duration
    if (!res || !res.data || !res.data.syncedLyrics) {
      const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]/g, "").trim() || title;
      const cleanArtist = artist.replace(/\s*(&|feat\.?|ft\.?|with|,|x).*$/i, "").trim() || artist;
      const normTargetTitle = normalizeLyricTitle(cleanTitle);
      const targetArtist = cleanArtist.toLowerCase();

      const searchQueries = [`${cleanArtist} ${cleanTitle}`];
      if (cleanTitle.toLowerCase() !== title.toLowerCase()) {
        searchQueries.push(`${artist} ${cleanTitle}`);
      }

      let allSearchItems: any[] = [];
      for (const sq of searchQueries) {
        const searchRes = await axios
          .get("https://lrclib.net/api/search", {
            params: { q: sq },
            timeout: 8000,
          })
          .catch(() => null);
        if (searchRes?.data && Array.isArray(searchRes.data) && searchRes.data.length > 0) {
          allSearchItems = searchRes.data;
          break;
        }
      }

      if (allSearchItems.length > 0) {
        const ranked = allSearchItems
          .map((item: any) => {
            let score = 0;
            const lowerItemArtist = (item.artistName || "").toLowerCase();
            const lowerItemTitle = (item.trackName || "").toLowerCase();
            const normItemTitle = normalizeLyricTitle(item.trackName || "");

            // Strict title verification so we never pick another song by the same artist
            const titleExact =
              normItemTitle === normTargetTitle ||
              lowerItemTitle === cleanTitle.toLowerCase();
            const titleContains =
              normTargetTitle.length >= 3 &&
              (normItemTitle.includes(normTargetTitle) || normTargetTitle.includes(normItemTitle));

            if (titleExact) {
              score += 120;
            } else if (titleContains) {
              score += 65;
            } else {
              return { item, score: -999 };
            }

            // Artist verification
            if (lowerItemArtist === targetArtist) {
              score += 90;
            } else if (
              lowerItemArtist.includes(targetArtist) ||
              targetArtist.includes(lowerItemArtist) ||
              lowerItemTitle.includes(targetArtist)
            ) {
              score += 55;
            } else {
              score -= 120;
            }

            if (item.syncedLyrics) score += 240; // Strongly prioritize synchronized lyrics
            else if (item.plainLyrics) score += 30;

            // Strict duration closeness check
            if (duration > 0 && item.duration > 0) {
              const diff = Math.abs(item.duration - duration);
              if (diff <= 1) score += 200;
              else if (diff <= 2) score += 160;
              else if (diff <= 4) score += 100;
              else if (diff <= 7) score += 40;
              else if (diff > 10) score -= Math.min(240, diff * 10);
            }

            return { item, score };
          })
          .filter((entry: any) => entry.score > 0)
          .sort((a: any, b: any) => b.score - a.score);

        if (ranked[0]) {
          res = { data: ranked[0].item } as any;
        } else if (plainFallbackItem) {
          res = { data: plainFallbackItem } as any;
        }
      }
    }

    if (res?.data) {
      const data = res.data;
      const syncedLrc = data.syncedLyrics ? parseLrc(data.syncedLyrics) : [];
      const plain = data.plainLyrics || "";
      const found = syncedLrc.length > 0 || plain.length > 0;
      const lrcDuration = Number(data.duration) > 0 ? Number(data.duration) : undefined;

      if (syncedLrc.length > 0 && lrcDuration) {
        (syncedLrc[0] as any).lrcDuration = lrcDuration;
      }

      const result: LyricsResponse = {
        found,
        synced: syncedLrc,
        plain,
        ...(lrcDuration ? { lrcDuration } : {}),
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
