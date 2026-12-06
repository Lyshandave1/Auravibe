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

export function parseLrc(lrcText: string, trackTitle = "", artistName = ""): SyncedLyricLine[] {
  if (!lrcText) return [];
  const lines = lrcText.split("\n");
  const synced: SyncedLyricLine[] = [];
  const emptyLineTimestamps: number[] = [];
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

    // Preserve empty timestamp lines (e.g. "[00:14.99] ") as explicit vocal-end markers for the preceding line
    if (!text) {
      for (const time of timestamps) {
        emptyLineTimestamps.push(time);
      }
      continue;
    }

    const explicitEndTime =
      parsedWords && parsedWords.length > 0
        ? parsedWords[parsedWords.length - 1].endTime
        : undefined;

    for (const time of timestamps) {
      synced.push({
        time,
        t: time,
        ...(explicitEndTime && explicitEndTime > time ? { endTime: explicitEndTime } : {}),
        text,
        ...(parsedWords && timestamps.length === 1 ? { words: parsedWords } : {}),
      } as any);
    }
  }

  synced.sort((a, b) => a.time - b.time);
  emptyLineTimestamps.sort((a, b) => a - b);

  // Strip non-vocal uploader credit / title header lines near the beginning of the LRC
  const normT = normalizeLyricTitle(trackTitle);
  const normA = normalizeLyricTitle(artistName);
  const filtered = synced.filter((line, idx) => {
    const txt = (line.text || "").trim();
    if (!txt) return false;
    // Remove pure symbol/placeholder lines like "(...)", "...", "♪"
    if (/^[\(\[\{]?\s*[.…♪♫*~_-]+\s*[\)\]\}]?$/.test(txt)) return false;
    // Remove uploader / LRC credit lines anywhere
    if (/^(synced|lyrics|transcribed|timed|lrc|edited|subtitles)\s*(by|:)/i.test(txt)) return false;
    if (/www\.|\.com|\.net|lrclib|musixmatch|megalobiz/i.test(txt)) return false;
    // If line is within the first 2 lines and < 4.5s, check if it's a "Song Title - Artist" header
    if (idx <= 1 && line.time < 4.5 && normT && normA) {
      const normLine = normalizeLyricTitle(txt);
      const hasBoth = normLine.includes(normT) && normLine.includes(normA);
      const hasDashSep = /\s[-–—:]\s/.test(txt);
      if (hasBoth && (hasDashSep || normLine === `${normT} ${normA}` || normLine === `${normA} ${normT}`)) {
        return false;
      }
    }
    return true;
  });

  // Attach explicit vocal-end markers from empty timestamp lines (e.g. "[00:05.16] Line" -> "[00:14.99] ")
  if (emptyLineTimestamps.length > 0 && filtered.length > 0) {
    for (let i = 0; i < filtered.length; i++) {
      const cur = filtered[i];
      if (cur.endTime && cur.endTime > cur.time) continue;
      const nextStart = i + 1 < filtered.length ? filtered[i + 1].time : Infinity;
      const matchingEnd = emptyLineTimestamps.find(
        (t) => t > cur.time + 0.4 && t <= nextStart
      );
      if (matchingEnd !== undefined) {
        cur.endTime = matchingEnd;
      }
    }
  }

  return filtered;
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

const VERSION_KEYWORDS = [
  "stripped",
  "remix",
  "acoustic",
  "live",
  "sped up",
  "slowed",
  "instrumental",
  "karaoke",
  "radio edit",
  "extended",
];

// Parse NetEase Cloud Music YRC millisecond word-by-word format:
// [lineStartMs,lineDurMs](wordStartMs,wordDurMs,0)Word (wordStartMs,wordDurMs,0)next
export function parseYrc(yrcText: string, trackTitle = "", artistName = ""): SyncedLyricLine[] {
  if (!yrcText) return [];
  const lines = yrcText.split("\n");
  const synced: SyncedLyricLine[] = [];
  const lineHeaderRegex = /^\[(\d+),(\d+)\](.*)$/;
  const wordTokenRegex = /\((\d+),(\d+),\d+\)([^\(]*)/g;
  const normT = normalizeLyricTitle(trackTitle);
  const normA = normalizeLyricTitle(artistName);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("{")) continue; // Skip JSON credit metadata lines
    const hMatch = trimmed.match(lineHeaderRegex);
    if (!hMatch) continue;

    const lineStartSec = Math.round((parseInt(hMatch[1], 10) / 1000) * 1000) / 1000;
    const lineDurSec = Math.round((parseInt(hMatch[2], 10) / 1000) * 1000) / 1000;
    const lineEndSec = Math.round((lineStartSec + lineDurSec) * 1000) / 1000;
    const body = hMatch[3];

    const rawTokens: Array<{ start: number; end: number; rawText: string }> = [];
    wordTokenRegex.lastIndex = 0;
    let wMatch;
    while ((wMatch = wordTokenRegex.exec(body)) !== null) {
      const wStart = Math.round((parseInt(wMatch[1], 10) / 1000) * 1000) / 1000;
      const wDur = Math.max(0.02, Math.round((parseInt(wMatch[2], 10) / 1000) * 1000) / 1000);
      const wEnd = Math.round((wStart + wDur) * 1000) / 1000;
      const rawText = wMatch[3] || "";
      if (rawText) {
        rawTokens.push({ start: wStart, end: wEnd, rawText });
      }
    }

    if (rawTokens.length === 0) continue;

    // Merge syllable/punctuation fragments that do not end with whitespace into whole space-separated words
    const mergedWords: SyncedLyricWord[] = [];
    for (const tok of rawTokens) {
      const cleanTxt = tok.rawText.trim();
      const endsWithSpace = /\s$/.test(tok.rawText);
      const startsWithSpace = /^\s/.test(tok.rawText);
      const isPurePunct = /^[,.;:!?\)\]\}”'"—–-]+$/.test(cleanTxt);

      if (!cleanTxt) continue;

      if (
        mergedWords.length > 0 &&
        (isPurePunct || (!startsWithSpace && !(mergedWords[mergedWords.length - 1] as any)._closed))
      ) {
        const prev = mergedWords[mergedWords.length - 1];
        prev.text = `${prev.text}${cleanTxt}`;
        prev.endTime = Math.max(prev.endTime || prev.time, tok.end);
        (prev as any)._closed = endsWithSpace;
      } else {
        const wObj: SyncedLyricWord & { _closed?: boolean } = {
          time: tok.start,
          endTime: tok.end,
          text: cleanTxt,
          _closed: endsWithSpace,
        };
        mergedWords.push(wObj);
      }
    }

    const cleanWords: SyncedLyricWord[] = mergedWords.map(({ time, endTime, text }) => ({
      time,
      endTime,
      text,
    }));

    const fullText = cleanWords.map((w) => w.text).join(" ").trim();
    if (!fullText) continue;

    // Skip credit lines or pure artist-name tags at the start of the track (e.g. "(Justin Bieber)" at 0s)
    if (/^(作词|作曲|编曲|制作人|混音|母带|lyricist|composer|arranged|produced)\s*[:：]/i.test(fullText)) {
      continue;
    }
    const normFull = normalizeLyricTitle(fullText.replace(/[（()）\[\]]/g, ""));
    if (
      synced.length === 0 &&
      lineStartSec < 2.0 &&
      normA &&
      (normFull === normA || normFull === `${normT} ${normA}` || normFull === `${normA} ${normT}`)
    ) {
      continue;
    }

    synced.push({
      time: lineStartSec,
      t: lineStartSec,
      endTime: lineEndSec > lineStartSec ? lineEndSec : undefined,
      text: fullText,
      words: cleanWords,
    } as any);
  }

  return synced;
}

async function fetchNetEaseWordSyncedLyrics(
  title: string,
  artist: string,
  duration = 0
): Promise<{ synced: SyncedLyricLine[]; plain: string; lrcDuration: number } | null> {
  try {
    const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]/g, "").trim() || title;
    const cleanArtist = artist.replace(/\s*(&|feat\.?|ft\.?|with|,|x).*$/i, "").trim() || artist;
    const normTargetTitle = normalizeLyricTitle(cleanTitle);
    const targetArtist = cleanArtist.toLowerCase();
    const lowerReqTitle = title.toLowerCase();

    const searchRes = await axios.post(
      "http://music.163.com/api/cloudsearch/pc",
      `s=${encodeURIComponent(`${cleanArtist} ${cleanTitle}`)}&type=1&offset=0&limit=6`,
      {
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Referer: "https://music.163.com",
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        },
        timeout: 4200,
      }
    );

    const songs: any[] = searchRes?.data?.result?.songs || [];
    if (songs.length === 0) return null;

    // Pick the best matching studio song candidate
    let bestSong: any = null;
    let bestScore = -999;

    for (const s of songs) {
      const sTitle = String(s.name || "");
      const lowerSTitle = sTitle.toLowerCase();
      const normSTitle = normalizeLyricTitle(sTitle);
      const sArtists: string[] = Array.isArray(s.ar)
        ? s.ar.map((a: any) => String(a.name || "").toLowerCase())
        : [];
      const sDurSec = s.dt ? Math.round(Number(s.dt) / 1000) : 0;

      if (normSTitle !== normTargetTitle && !normSTitle.includes(normTargetTitle)) continue;
      const artistMatched = sArtists.some(
        (a) => a === targetArtist || a.includes(targetArtist) || targetArtist.includes(a)
      );
      if (!artistMatched) continue;

      let score = normSTitle === normTargetTitle ? 120 : 70;
      for (const kw of VERSION_KEYWORDS) {
        const reqHas = lowerReqTitle.includes(kw);
        const itemHas = lowerSTitle.includes(kw);
        if (reqHas && itemHas) score += 100;
        else if (!reqHas && itemHas) score -= 220;
        else if (reqHas && !itemHas) score -= 160;
      }

      if (duration > 0 && sDurSec > 0) {
        const diff = Math.abs(sDurSec - duration);
        if (diff <= 1) score += 200;
        else if (diff <= 2) score += 160;
        else if (diff <= 3) score += 90;
        else if (diff > 4) continue; // Strict duration guard so word timestamps match audio 1:1
      }

      if (score > bestScore) {
        bestScore = score;
        bestSong = s;
      }
    }

    if (!bestSong || bestScore < 100) return null;

    const lyrRes = await axios.get(
      `https://interface3.music.163.com/api/song/lyric/v1?id=${bestSong.id}&cp=false&tv=0&lv=0&rv=0&kv=0&yv=1&ytv=0&yrv=0`,
      {
        headers: {
          Referer: "https://music.163.com",
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        },
        timeout: 4200,
      }
    );

    const yrcRaw = lyrRes?.data?.yrc?.lyric;
    if (!yrcRaw || typeof yrcRaw !== "string") return null;

    const parsedYrc = parseYrc(yrcRaw, title, cleanArtist);
    if (parsedYrc.length < 4) return null;

    const lrcDuration = bestSong.dt ? Math.round(Number(bestSong.dt) / 1000) : duration;
    const plain = parsedYrc.map((l) => l.text).join("\n");
    return {
      synced: parsedYrc,
      plain,
      lrcDuration,
    };
  } catch {
    return null;
  }
}

export async function fetchLyrics(
  title: string,
  artist: string,
  duration = 0,
  refresh = false
): Promise<LyricsResponse> {
  const durBucket = duration > 0 ? Math.round(duration) : 0;
  const key = `v4:${artist}|${title}|${durBucket}`.toLowerCase().trim();

  if (!refresh) {
    try {
      const cached = await db.query.lyricsCache.findFirst({
        where: eq(lyricsCache.key, key),
      });
      if (cached) {
        const syncedArr = (cached.synced as SyncedLyricLine[]) || [];
        const savedLrcDur = Number((syncedArr[0] as any)?.lrcDuration || 0);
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
    const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]/g, "").trim() || title;
    const cleanArtist = artist.replace(/\s*(&|feat\.?|ft\.?|with|,|x).*$/i, "").trim() || artist;
    const normTargetTitle = normalizeLyricTitle(cleanTitle);
    const targetArtist = cleanArtist.toLowerCase();
    const lowerRequestedTitle = title.toLowerCase();

    // Query LRCLIB (/api/get + /api/search) AND NetEase Word-by-Word YRC in parallel
    const [exactRes, searchRes, yrcCandidate] = await Promise.all([
      axios
        .get("https://lrclib.net/api/get", {
          params: {
            track_name: title,
            artist_name: artist,
            duration: duration > 0 ? duration : undefined,
          },
          timeout: 7000,
        })
        .catch(() => null),
      axios
        .get("https://lrclib.net/api/search", {
          params: { q: `${cleanArtist} ${cleanTitle}` },
          timeout: 7000,
        })
        .catch(() => null),
      fetchNetEaseWordSyncedLyrics(title, artist, duration),
    ]);

    // If true studio millisecond word-by-word YRC is available and matches duration, use it!
    if (yrcCandidate && yrcCandidate.synced.length >= 4) {
      const syncedLrc = yrcCandidate.synced;
      const lrcDuration = yrcCandidate.lrcDuration || (duration > 0 ? duration : undefined);
      if (syncedLrc.length > 0 && lrcDuration) {
        (syncedLrc[0] as any).lrcDuration = lrcDuration;
      }
      const result: LyricsResponse = {
        found: true,
        synced: syncedLrc,
        plain: yrcCandidate.plain,
        ...(lrcDuration ? { lrcDuration } : {}),
        source: "yrc-word-sync",
        cached: false,
      };

      try {
        const expireAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
        await db
          .insert(lyricsCache)
          .values({
            key,
            synced: syncedLrc,
            plain: yrcCandidate.plain,
            found: true,
            expireAt,
          })
          .onConflictDoUpdate({
            target: lyricsCache.key,
            set: { synced: syncedLrc, plain: yrcCandidate.plain, found: true, expireAt },
          });
      } catch {}

      return result;
    }

    const poolMap = new Map<string, any>();
    if (exactRes?.data && (exactRes.data.syncedLyrics || exactRes.data.plainLyrics)) {
      const idKey = String(exactRes.data.id || `exact_${exactRes.data.duration || 0}`);
      poolMap.set(idKey, exactRes.data);
    }
    if (searchRes?.data && Array.isArray(searchRes.data)) {
      for (const item of searchRes.data) {
        if (item && (item.syncedLyrics || item.plainLyrics)) {
          const idKey = String(item.id || `${item.trackName}_${item.duration}_${(item.syncedLyrics || "").slice(0, 32)}`);
          if (!poolMap.has(idKey)) {
            poolMap.set(idKey, item);
          }
        }
      }
    }

    // Fallback secondary search if pool is still empty and title had parentheticals/featuring
    if (poolMap.size === 0 && cleanTitle.toLowerCase() !== title.toLowerCase()) {
      const altSearch = await axios
        .get("https://lrclib.net/api/search", {
          params: { q: `${artist} ${cleanTitle}` },
          timeout: 6500,
        })
        .catch(() => null);
      if (altSearch?.data && Array.isArray(altSearch.data)) {
        for (const item of altSearch.data) {
          if (item && (item.syncedLyrics || item.plainLyrics)) {
            poolMap.set(String(item.id || Math.random()), item);
          }
        }
      }
    }

    const allCandidates = Array.from(poolMap.values());

    if (allCandidates.length > 0) {
      // Pre-parse synced lines for each candidate to enable Multi-Candidate Vocal-Onset Consensus
      const enrichedPool = allCandidates.map((item: any) => {
        const parsedSynced = item.syncedLyrics
          ? parseLrc(item.syncedLyrics, title, cleanArtist)
          : [];
        const firstTime = parsedSynced.length > 0 ? parsedSynced[0].time : -1;
        const secondTime = parsedSynced.length > 1 ? parsedSynced[1].time : -1;
        const firstGap = firstTime >= 0 && secondTime >= 0 ? secondTime - firstTime : 0;
        const hasWordSync = parsedSynced.some((l) => l.words && l.words.length > 0);
        const endTimeCount = parsedSynced.filter((l) => l.endTime && l.endTime > l.time).length;
        return {
          item,
          parsedSynced,
          firstTime,
          secondTime,
          firstGap,
          hasWordSync,
          hasExplicitEndTimes: endTimeCount >= 3,
        };
      });

      // Compute consensus vocal start time among candidates that match the target song and duration
      const validSyncedStarts = enrichedPool
        .filter((c) => {
          if (c.parsedSynced.length < 3) return false;
          const normItemTitle = normalizeLyricTitle(c.item.trackName || "");
          if (normItemTitle !== normTargetTitle && !normItemTitle.includes(normTargetTitle)) {
            return false;
          }
          if (duration > 0 && c.item.duration > 0 && Math.abs(c.item.duration - duration) > 5) {
            return false;
          }
          return true;
        })
        .map((c) => c.firstTime);

      const delayedStartCount = validSyncedStarts.filter((t) => t >= 4.0).length;
      const hasConsensusIntro = delayedStartCount >= 1 && delayedStartCount >= validSyncedStarts.length * 0.4;

      const ranked = enrichedPool
        .map((c) => {
          const { item, parsedSynced, firstTime, firstGap, hasWordSync, hasExplicitEndTimes } = c;
          let score = 0;
          const lowerItemArtist = (item.artistName || "").toLowerCase();
          const lowerItemTitle = (item.trackName || "").toLowerCase();
          const lowerItemAlbum = (item.albumName || "").toLowerCase();
          const normItemTitle = normalizeLyricTitle(item.trackName || "");

          // 1. Strict title verification
          const titleExact =
            normItemTitle === normTargetTitle || lowerItemTitle === cleanTitle.toLowerCase();
          const titleContains =
            normTargetTitle.length >= 3 &&
            (normItemTitle.includes(normTargetTitle) || normTargetTitle.includes(normItemTitle));

          if (titleExact) {
            score += 130;
          } else if (titleContains) {
            score += 65;
          } else {
            return { ...c, score: -9999 };
          }

          // 2. Artist verification
          if (lowerItemArtist === targetArtist) {
            score += 95;
          } else if (
            lowerItemArtist.includes(targetArtist) ||
            targetArtist.includes(lowerItemArtist.replace(/\s*-\s*$/, "").trim()) ||
            lowerItemTitle.includes(targetArtist)
          ) {
            score += 65;
          } else {
            score -= 150;
          }

          // 3. Studio version vs Lyric Video / Live / Remix / Stripped verification
          if (/lyric video|official video|music video|\bmv\b/i.test(lowerItemTitle)) {
            score -= 110;
          }
          for (const kw of VERSION_KEYWORDS) {
            const reqHas = lowerRequestedTitle.includes(kw);
            const itemHas = lowerItemTitle.includes(kw) || lowerItemAlbum.includes(kw);
            if (reqHas && itemHas) {
              score += 110;
            } else if (!reqHas && itemHas) {
              score -= 220;
            } else if (reqHas && !itemHas) {
              score -= 160;
            }
          }

          // 4. Synced status, Enhanced word-level LRC bonus & Explicit phrase-end markers bonus
          if (parsedSynced.length > 0) {
            score += 260;
            if (hasWordSync) score += 160;
            if (hasExplicitEndTimes) score += 65;
          } else if (item.plainLyrics) {
            score += 30;
          }

          // 5. Strict Studio Duration Closeness Lock
          if (duration > 0 && item.duration > 0) {
            const diff = Math.abs(item.duration - duration);
            if (diff <= 0.6) score += 240;
            else if (diff <= 1.2) score += 210;
            else if (diff <= 2.2) score += 165;
            else if (diff <= 4.0) score += 90;
            else if (diff <= 7.0) score += 30;
            else if (diff > 9.0) score -= Math.min(260, Math.round(diff * 12));
          }

          // 6. Multi-Candidate Vocal-Onset Consensus Guard:
          // Penalize LRC files that prematurely tag a video title card at < 2.0s followed by a long > 6.5s gap
          // when consensus studio LRCs start vocals after the instrumental intro (>= 4.0s).
          if (parsedSynced.length > 1 && firstTime >= 0 && firstTime < 2.0 && firstGap >= 6.5) {
            if (hasConsensusIntro) {
              score -= 220;
            } else {
              score -= 85;
            }
          }

          return { ...c, score };
        })
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score);

      const best = ranked[0];
      if (best) {
        const data = best.item;
        const syncedLrc = best.parsedSynced;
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
