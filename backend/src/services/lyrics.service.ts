import axios from "axios";
import { db } from "../db/index.js";
import { lyricsCache } from "../db/schema.js";
import { eq, sql } from "drizzle-orm";
import { LyricsResponse, SyncedLyricLine, SyncedLyricWord } from "../types.js";
import { resolveCanonicalTrackDuration } from "./youtube.service.js";

let legacyLyricsCachePurged = false;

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

function decodeHtmlEntities(str = ""): string {
  if (!str || !str.includes("&")) return str;
  return str
    .replace(/&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = parseInt(dec, 10);
      return !isNaN(code) ? String.fromCharCode(code) : _m;
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = parseInt(hex, 16);
      return !isNaN(code) ? String.fromCharCode(code) : _m;
    });
}

function isStudioCreditOrHeaderLine(
  txt: string,
  time: number,
  idx: number,
  normT: string,
  normA: string
): boolean {
  const clean = txt.trim();
  if (!clean) return true;

  // 1. Pure symbol/placeholder lines like "(...)", "...", "♪", "//"
  if (/^[\(\[\{]?\s*[.…♪♫*~_\/\\-]+[\)\]\}]?$/.test(clean)) return true;

  // 2. English / OPM studio credit & LRC uploader lines anywhere in the track
  if (
    /^(synced|lyrics?|lyricists?|transcribed|timed|lrc|edited|subtitles|composed|composers?|produced|producers?|arranged|arrangers?|written|mixed|mixing|mastered|mastering|performed|vocals?|beat|music|published|publisher|recording|recorded|engineered|guitars?|bass|drums?|strings|keyboards?|piano|synths?|chorus|backing\s*vocals?|executive\s*producer|op|sp|tw)\s*(by\b|[:：])/i.test(
      clean
    )
  ) {
    return true;
  }

  // 3. Chinese / CJK studio credit prefixes (QQ Music / NetEase) anywhere in the track
  if (
    /^(作词|作曲|编曲|制作人?|混音|母带|演唱|和声|录音|吉他|贝斯|鼓|弦乐|键盘|钢琴|出品|发行|词|曲|监制|统筹|宣传|推广|企划|混音师?|母带工程师?|录音师?)\s*[:：]/i.test(
      clean
    )
  ) {
    return true;
  }

  // 4. Website / LRC generator watermarks
  if (/www\.|\.com|\.net|lrclib|musixmatch|megalobiz|rentanadviser|lrcgenerator/i.test(clean)) {
    return true;
  }

  // 4b. Inline publishing, copyright, and licensing notices
  if (
    /\b(publishing|administered by|all rights reserved|used by permission|songs of universal|sony\/atv|warner-tamerlane|wc music|bmg|kobalt|universal music|songs llc|music llc|music inc|music corp|music publishing|courtesy of)\b/i.test(
      clean
    ) ||
    /\b(bmi|ascap|sesac|gmr|prs|socan)\s*[\)\]]/i.test(clean) ||
    /[℗©]|\(p\)\s*\d{4}|\(c\)\s*\d{4}/i.test(clean)
  ) {
    return true;
  }

  // 4c. Inline studio recording, engineering, and instrument credits
  if (
    /\b(recorded by|recorded at|mixed by|mixed at|mastered by|mastered at|engineered by|engineered at|assisted by|produced by|written by|co-written by|arranged by|program(?:med|ming) by|strings by|synth bass by|keyboards by|drums by|live drums|percussion programming|bass by|guitars? by|electric and acoustic guitars|saxophones?,\s*flute|background vocals by|backing vocals by|vocal production by|pleasure hill recording|rough customer studio|sound house recording|long pond|conway recording|electric lady studios)\b/i.test(
      clean
    )
  ) {
    return true;
  }

  // 4d. Multi-line wrapped studio/location credit fragments ending in unmatched ")"
  if (
    clean.includes(")") &&
    !clean.includes("(") &&
    (/\b(studio|recording|sound|pond|music|publishing|records|brooklyn|new york|portland|lakeland|hudson valley|los angeles|nashville|london)\b.*?\)/i.test(
      clean
    ) ||
      /,\s*[A-Z]{2}\s*\)/.test(clean))
  ) {
    return true;
  }

  // 5. Title / Artist header lines near the beginning of the LRC (indices 0..4, < 6.0s)
  if (idx <= 4 && time < 6.0 && (normT || normA)) {
    const normLine = normalizeLyricTitle(clean.replace(/[（()）\[\]]/g, ""));
    if (!normLine) return true;
    if (idx === 0 && time < 2.0 && normA && normLine === normA) {
      return true;
    }
    if (normT && normA) {
      const primaryArtist = normA.split(/\s+/)[0] || normA;
      const hasTitle = normLine.includes(normT);
      const hasArtist = normLine.includes(normA) || (primaryArtist.length >= 3 && normLine.includes(primaryArtist));
      const hasDashSep = /\s[-–—:：/]\s/.test(clean);
      if (
        hasTitle &&
        hasArtist &&
        (hasDashSep ||
          normLine === `${normT} ${normA}` ||
          normLine === `${normA} ${normT}` ||
          normLine.length <= normT.length + normA.length + 10)
      ) {
        return true;
      }
    }
  }

  return false;
}

export function parseLrc(lrcText: string, trackTitle = "", artistName = ""): SyncedLyricLine[] {
  if (!lrcText) return [];
  const decodedLrc = decodeHtmlEntities(lrcText);
  const lines = decodedLrc.split("\n");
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
      trimmed.startsWith("{") ||
      trimmed.startsWith("[offset:") ||
      trimmed.startsWith("[ti:") ||
      trimmed.startsWith("[ar:") ||
      trimmed.startsWith("[al:") ||
      trimmed.startsWith("[by:")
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
      .replace(/\s*\^.*$/, "")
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

  // Strip non-vocal uploader credit / title header lines and trailing booklet liner notes
  const normT = normalizeLyricTitle(trackTitle);
  const normA = normalizeLyricTitle(artistName);
  const cleaned = stripTrailingCreditsBlock(synced, normT, normA);
  const filtered = cleaned.filter(
    (line, idx) => !isStudioCreditOrHeaderLine(line.text || "", line.time, idx, normT, normA)
  );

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

function isLikelyLinerNoteLine(
  txt: string,
  time: number,
  idx: number,
  normT: string,
  normA: string
): boolean {
  const clean = txt.trim();
  if (!clean) return true;
  if (isStudioCreditOrHeaderLine(clean, time, idx, normT, normA)) return true;
  if (clean.includes(")") && !clean.includes("(")) return true;
  if (/^[A-Z][a-zA-Z.'-]+(?:\s+[A-Z][a-zA-Z.'-]+)*\s+at\s+[A-Z]/.test(clean)) return true;
  if (/^[A-Za-z0-9 ,.'&/-]+\s+(?:Records|Recording|Music|Publishing)\b/i.test(clean)) return true;
  return false;
}

function stripTrailingCreditsBlock(
  lines: SyncedLyricLine[],
  normT: string,
  normA: string
): SyncedLyricLine[] {
  if (lines.length < 4) return lines;
  const minStartIdx = Math.floor(lines.length * 0.5);

  for (let i = minStartIdx; i < lines.length; i++) {
    const txt = (lines[i].text || "").trim();
    if (!isStudioCreditOrHeaderLine(txt, lines[i].time, i, normT, normA)) continue;

    // Require either: all remaining lines look like credits/continuations,
    // or at least 2 credit lines appear from this point onward and none look like normal chorus vocals.
    const tail = lines.slice(i);
    const linerCount = tail.filter((l, offset) =>
      isLikelyLinerNoteLine(l.text || "", l.time, i + offset, normT, normA)
    ).length;
    if (linerCount === tail.length || (tail.length >= 2 && linerCount >= Math.ceil(tail.length * 0.75))) {
      return lines.slice(0, i);
    }
  }
  return lines;
}

function sanitizePlainLyrics(plainText: string, trackTitle = "", artistName = ""): string {
  if (!plainText) return "";
  const normT = normalizeLyricTitle(trackTitle);
  const normA = normalizeLyricTitle(artistName);
  const rawLines = decodeHtmlEntities(plainText)
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const pseudoSynced: SyncedLyricLine[] = rawLines.map((text, idx) => ({
    time: idx,
    t: idx,
    text,
  }));
  const stripped = stripTrailingCreditsBlock(pseudoSynced, normT, normA);
  return stripped
    .filter((l, idx) => !isStudioCreditOrHeaderLine(l.text || "", 999, idx + 10, normT, normA))
    .map((l) => l.text)
    .join("\n");
}

function normalizeLyricTitle(str = ""): string {
  return str
    .replace(/\s*[\(\[].*?[\)\]]/g, "")
    .replace(/\s+\b(?:feat\b\.?|featuring\b|ft\b\.?)\s+.*$/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9\u00C0-\u024F\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripLyricCollaborators(artist = ""): string {
  return (
    artist
      .replace(
        /,\s*.*$|;\s*.*$|\s+(?:&|\bfeat\b\.?|\bfeaturing\b|\bft\b\.?|\bwith\b|\bx\b)\s+.*$/i,
        ""
      )
      .trim() || artist.trim()
  );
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
  "wedding",
  "cover",
  "demo",
  "reverb",
  "nightcore",
  "8d",
  "纯音乐",
  "伴奏",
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

    if (!fullText) continue;

    synced.push({
      time: lineStartSec,
      t: lineStartSec,
      endTime: lineEndSec > lineStartSec ? lineEndSec : undefined,
      text: fullText,
      words: cleanWords,
    } as any);
  }

  const trimmedTail = stripTrailingCreditsBlock(synced, normT, normA);
  return trimmedTail.filter(
    (line, idx) => !isStudioCreditOrHeaderLine(line.text || "", line.time, idx, normT, normA)
  );
}

interface NetEaseFetchResult {
  yrcCandidate: { synced: SyncedLyricLine[]; plain: string; lrcDuration: number } | null;
  lrcCandidate: any | null;
}

async function fetchNetEaseWordSyncedLyrics(
  title: string,
  artist: string,
  duration = 0
): Promise<NetEaseFetchResult> {
  try {
    const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]/g, "").trim() || title;
    const cleanArtist = stripLyricCollaborators(artist);
    const normTargetTitle = normalizeLyricTitle(cleanTitle);
    const targetArtist = cleanArtist.toLowerCase();
    const lowerReqTitle = title.toLowerCase();

    const searchRes = await axios.post(
      "https://music.163.com/api/cloudsearch/pc",
      `s=${encodeURIComponent(`${cleanArtist} ${cleanTitle}`)}&type=1&offset=0&limit=6`,
      {
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Referer: "https://music.163.com",
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        },
        timeout: 2400,
      }
    );

    const songs: any[] = searchRes?.data?.result?.songs || [];
    if (songs.length === 0) return { yrcCandidate: null, lrcCandidate: null };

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

    if (!bestSong || bestScore < 100) return { yrcCandidate: null, lrcCandidate: null };

    const lyrRes = await axios.get(
      `https://interface3.music.163.com/api/song/lyric/v1?id=${bestSong.id}&cp=false&tv=0&lv=1&rv=0&kv=0&yv=1&ytv=0&yrv=0`,
      {
        headers: {
          Referer: "https://music.163.com",
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        },
        timeout: 2400,
      }
    );

    const lrcDuration = bestSong.dt ? Math.round(Number(bestSong.dt) / 1000) : duration;
    const artistJoined = Array.isArray(bestSong.ar)
      ? bestSong.ar.map((a: any) => a.name).join(", ")
      : cleanArtist;

    let yrcCandidate: { synced: SyncedLyricLine[]; plain: string; lrcDuration: number } | null = null;
    const yrcRaw = lyrRes?.data?.yrc?.lyric;
    if (yrcRaw && typeof yrcRaw === "string") {
      const parsedYrc = parseYrc(yrcRaw, title, cleanArtist);
      if (parsedYrc.length >= 4) {
        yrcCandidate = {
          synced: parsedYrc,
          plain: parsedYrc.map((l) => l.text).join("\n"),
          lrcDuration,
        };
      }
    }

    let lrcCandidate: any | null = null;
    const lrcRaw = lyrRes?.data?.lrc?.lyric;
    if (lrcRaw && typeof lrcRaw === "string" && /\[\d{2}:\d{2}/.test(lrcRaw)) {
      const parsedLrc = parseLrc(lrcRaw, title, cleanArtist);
      if (parsedLrc.length >= 4) {
        lrcCandidate = {
          id: `netease_${bestSong.id}`,
          trackName: String(bestSong.name || title),
          artistName: artistJoined,
          albumName: String(bestSong.al?.name || ""),
          duration: lrcDuration,
          syncedLyrics: lrcRaw,
          plainLyrics: parsedLrc.map((l) => l.text).join("\n"),
          _provider: "netease-lrc",
        };
      }
    }

    return { yrcCandidate, lrcCandidate };
  } catch {
    return { yrcCandidate: null, lrcCandidate: null };
  }
}

async function fetchQQMusicCandidates(
  title: string,
  artist: string,
  duration = 0
): Promise<any[]> {
  try {
    const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]/g, "").trim() || title;
    const cleanArtist = stripLyricCollaborators(artist);
    const normTargetTitle = normalizeLyricTitle(cleanTitle);
    const targetArtist = normalizeLyricTitle(cleanArtist);
    const lowerReqTitle = title.toLowerCase();

    const searchRes = await axios.get("https://c.y.qq.com/soso/fcgi-bin/client_search_cp", {
      params: {
        w: `${cleanArtist} ${cleanTitle}`,
        format: "json",
        n: 8,
      },
      headers: {
        Referer: "https://y.qq.com/",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
      timeout: 2400,
    });

    const list: any[] = searchRes?.data?.data?.song?.list || [];
    if (list.length === 0) return [];

    const scoredCandidates: Array<{ song: any; score: number }> = [];
    for (const s of list) {
      const sTitle = String(s.songname || "");
      const lowerSTitle = sTitle.toLowerCase();
      const normSTitle = normalizeLyricTitle(sTitle);
      const sSingers: string[] = Array.isArray(s.singer)
        ? s.singer.map((a: any) => normalizeLyricTitle(String(a.name || "")))
        : [];
      const sDurSec = Number(s.interval || 0);

      if (!s.songmid) continue;
      if (normSTitle !== normTargetTitle && !normSTitle.includes(normTargetTitle)) continue;

      const artistMatched = sSingers.some(
        (a) => a && (a === targetArtist || a.includes(targetArtist) || targetArtist.includes(a))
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
        if (diff <= 1.5) score += 200;
        else if (diff <= 3.0) score += 140;
        else if (diff <= 5.0) score += 60;
        else if (diff > 7.0) continue;
      }

      if (score >= 60) {
        scoredCandidates.push({ song: s, score });
      }
    }

    scoredCandidates.sort((a, b) => b.score - a.score);
    const topMatches = scoredCandidates.slice(0, 2);
    if (topMatches.length === 0) return [];

    const fetched = await Promise.all(
      topMatches.map(async ({ song }) => {
        try {
          const lyrRes = await axios.get(
            "https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg",
            {
              params: {
                songmid: song.songmid,
                format: "json",
                nobase64: 1,
              },
              headers: {
                Referer: "https://y.qq.com/",
                "User-Agent":
                  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
              },
              timeout: 2400,
            }
          );

          const rawLyric = decodeHtmlEntities(String(lyrRes?.data?.lyric || ""));
          if (!rawLyric || !/\[\d{2}:\d{2}/.test(rawLyric)) return null;

          const parsed = parseLrc(rawLyric, title, cleanArtist);
          if (parsed.length < 4) return null;

          const singerJoined = Array.isArray(song.singer)
            ? song.singer.map((a: any) => a.name).join(", ")
            : cleanArtist;

          return {
            id: `qq_${song.songmid}`,
            trackName: String(song.songname || title),
            artistName: singerJoined,
            albumName: String(song.albumname || ""),
            duration: Number(song.interval || duration),
            syncedLyrics: rawLyric,
            plainLyrics: parsed.map((l) => l.text).join("\n"),
            _provider: "qq-music",
          };
        } catch {
          return null;
        }
      })
    );

    return fetched.filter(Boolean);
  } catch {
    return [];
  }
}

const LRCLIB_HEADERS = {
  "User-Agent": "Auravibe/2.0 (https://auravibe.app)",
  Accept: "application/json",
};

async function lrclibGetWithRetry(url: string, params: Record<string, any>, timeoutMs = 2800): Promise<any> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await axios.get(url, {
        params,
        headers: LRCLIB_HEADERS,
        timeout: attempt === 0 ? timeoutMs : Math.min(2000, timeoutMs),
      });
    } catch (err: any) {
      if (err?.response?.status === 404) return null;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 150));
      }
    }
  }
  return null;
}

const inFlightLyricsRequests = new Map<string, Promise<LyricsResponse>>();

export async function fetchLyrics(
  title: string,
  artist: string,
  duration = 0,
  refresh = false
): Promise<LyricsResponse> {
  const effectiveDuration = await resolveCanonicalTrackDuration(title, artist, duration);
  const durBucket = effectiveDuration > 0 ? Math.round(effectiveDuration) : 0;
  const key = `v7:${artist}|${title}|${durBucket}`.toLowerCase().trim();

  if (!legacyLyricsCachePurged) {
    legacyLyricsCachePurged = true;
    try {
      await db.delete(lyricsCache).where(sql`${lyricsCache.key} NOT LIKE 'v7:%'`);
    } catch {
      // Ignore cleanup error
    }
  }

  if (!refresh && inFlightLyricsRequests.has(key)) {
    return inFlightLyricsRequests.get(key)!;
  }

  const promise = fetchLyricsInternal(key, title, artist, effectiveDuration, refresh);
  if (!refresh) {
    inFlightLyricsRequests.set(key, promise);
    promise.finally(() => {
      inFlightLyricsRequests.delete(key);
    });
  }
  return promise;
}

async function fetchLyricsInternal(
  key: string,
  title: string,
  artist: string,
  duration = 0,
  refresh = false
): Promise<LyricsResponse> {
  if (!refresh) {
    try {
      const cached = await db.query.lyricsCache.findFirst({
        where: eq(lyricsCache.key, key),
      });
      if (cached && cached.found) {
        const syncedArr = (cached.synced as SyncedLyricLine[]) || [];
        // Only serve immediately from cache if it contains synchronized lines;
        // if plain-only, re-check providers so newly available synced LRC can upgrade it.
        if (syncedArr.length > 0) {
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
      }
    } catch {
      // Proceed to API on cache read error
    }
  }

  try {
    const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]/g, "").trim() || title;
    const cleanArtist = stripLyricCollaborators(artist);
    const normTargetTitle = normalizeLyricTitle(cleanTitle);
    const targetArtist = cleanArtist.toLowerCase();
    const lowerRequestedTitle = title.toLowerCase();

    // Query LRCLIB, NetEase (YRC + LRC), and QQ Music Synced LRC in parallel with Early-Exit Racing:
    // As soon as NetEase YRC word-sync OR LRCLIB synced lyrics resolve, give slower providers at most
    // a 350-400ms grace window instead of blocking on a multi-second timeout.
    const lrclibPromise = lrclibGetWithRetry("https://lrclib.net/api/search", {
      q: `${cleanArtist} ${cleanTitle}`,
    });
    const netEasePromise = fetchNetEaseWordSyncedLyrics(title, artist, duration);
    const qqPromise = fetchQQMusicCandidates(title, artist, duration);

    const graceWait = <T,>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
      Promise.race([p, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);

    await Promise.race([
      netEasePromise.then((ne) =>
        ne?.yrcCandidate && ne.yrcCandidate.synced.length >= 4
          ? true
          : new Promise<never>(() => {})
      ),
      lrclibPromise.then((lr) =>
        Array.isArray(lr?.data) && lr.data.some((d: any) => d?.syncedLyrics)
          ? true
          : new Promise<never>(() => {})
      ),
      Promise.all([lrclibPromise, netEasePromise, qqPromise]).then(() => true),
    ]);

    const [searchRes, netEaseRes, qqCandidates] = await Promise.all([
      graceWait<any>(lrclibPromise, 400, null),
      graceWait<NetEaseFetchResult>(netEasePromise, 400, { yrcCandidate: null, lrcCandidate: null }),
      graceWait<any[]>(qqPromise, 350, []),
    ]);

    const exactRes =
      !searchRes?.data || (Array.isArray(searchRes.data) && searchRes.data.length === 0)
        ? await lrclibGetWithRetry("https://lrclib.net/api/get", {
            track_name: title,
            artist_name: artist,
            duration: duration > 0 ? duration : undefined,
          })
        : null;

    const yrcCandidate = netEaseRes?.yrcCandidate || null;

    // If true studio millisecond word-by-word YRC is available and matches studio duration, use it!
    if (
      yrcCandidate &&
      yrcCandidate.synced.length >= 4 &&
      (duration <= 0 || !yrcCandidate.lrcDuration || Math.abs(yrcCandidate.lrcDuration - duration) <= 2.5)
    ) {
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
          const idKey = String(
            item.id || `${item.trackName}_${item.duration}_${(item.syncedLyrics || "").slice(0, 32)}`
          );
          if (!poolMap.has(idKey)) {
            poolMap.set(idKey, item);
          }
        }
      }
    }
    if (netEaseRes?.lrcCandidate) {
      poolMap.set(String(netEaseRes.lrcCandidate.id), netEaseRes.lrcCandidate);
    }
    if (Array.isArray(qqCandidates)) {
      for (const qqItem of qqCandidates) {
        if (qqItem && qqItem.id) {
          poolMap.set(String(qqItem.id), qqItem);
        }
      }
    }

    // Fallback secondary search if pool is still empty and title had parentheticals/featuring
    if (poolMap.size === 0 && cleanTitle.toLowerCase() !== title.toLowerCase()) {
      const altSearch = await axios
        .get("https://lrclib.net/api/search", {
          params: { q: `${artist} ${cleanTitle}` },
          timeout: 2500,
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
      // Pre-parse synced lines for each candidate to enable Multi-Provider Vocal-Onset Consensus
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

      // Check if we have at least one exact studio-duration synced candidate (|diff| <= 2.5s)
      const studioMatchedCandidates = enrichedPool.filter((c) => {
        if (c.parsedSynced.length < 3) return false;
        const normItemTitle = normalizeLyricTitle(c.item.trackName || "");
        if (normItemTitle !== normTargetTitle && !normItemTitle.includes(normTargetTitle)) {
          return false;
        }
        if (duration > 0 && c.item.duration > 0 && Math.abs(c.item.duration - duration) > 2.5) {
          return false;
        }
        return true;
      });
      const hasExactStudioSynced = studioMatchedCandidates.length > 0;

      // Compute consensus vocal start time among candidates that match the target song and duration
      const validSyncedStarts = enrichedPool
        .filter((c) => {
          if (c.parsedSynced.length < 3) return false;
          const normItemTitle = normalizeLyricTitle(c.item.trackName || "");
          if (normItemTitle !== normTargetTitle && !normItemTitle.includes(normTargetTitle)) {
            return false;
          }
          if (duration > 0 && c.item.duration > 0 && Math.abs(c.item.duration - duration) > 4.5) {
            return false;
          }
          return true;
        })
        .map((c) => c.firstTime)
        .filter((t) => t >= 0)
        .sort((a, b) => a - b);

      const delayedStartCount = validSyncedStarts.filter((t) => t >= 4.0).length;
      const hasConsensusIntro =
        delayedStartCount >= 1 && delayedStartCount >= validSyncedStarts.length * 0.4;
      const consensusFirstTime =
        validSyncedStarts.length >= 2
          ? validSyncedStarts[Math.floor(validSyncedStarts.length / 2)]
          : -1;

      const ranked = enrichedPool
        .map((c) => {
          const { item, parsedSynced, firstTime, firstGap, hasWordSync, hasExplicitEndTimes } = c;
          let score = 0;
          const lowerItemArtist = (item.artistName || "").toLowerCase();
          const lowerItemTitle = (item.trackName || "").toLowerCase();
          const lowerItemAlbum = (item.albumName || "").toLowerCase();
          const normItemTitle = normalizeLyricTitle(item.trackName || "");
          const normItemArtist = normalizeLyricTitle(item.artistName || "");
          const normTargetArtist = normalizeLyricTitle(cleanArtist);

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

          // 2. Artist verification (including hyphenated/spaced variants like Flow G vs Flow-G)
          if (lowerItemArtist === targetArtist || normItemArtist === normTargetArtist) {
            score += 95;
          } else if (
            lowerItemArtist.includes(targetArtist) ||
            normItemArtist.includes(normTargetArtist) ||
            targetArtist.includes(lowerItemArtist.replace(/\s*-\s*$/, "").trim()) ||
            lowerItemTitle.includes(targetArtist)
          ) {
            score += 75;
          } else {
            score -= 180;
          }

          // 3. Studio version vs Lyric Video / Live / Remix / Stripped verification
          if (/lyric video|official video|music video|\bmv\b/i.test(lowerItemTitle)) {
            score -= 130;
          }
          for (const kw of VERSION_KEYWORDS) {
            const reqHas = lowerRequestedTitle.includes(kw);
            const itemHas = lowerItemTitle.includes(kw) || lowerItemAlbum.includes(kw);
            if (reqHas && itemHas) {
              score += 110;
            } else if (!reqHas && itemHas) {
              score -= 240;
            } else if (reqHas && !itemHas) {
              score -= 160;
            }
          }

          // 4. Synced status, Enhanced word-level LRC bonus & Explicit phrase-end markers bonus
          if (parsedSynced.length > 0) {
            score += 280;
            if (hasWordSync) score += 160;
            if (hasExplicitEndTimes) score += 65;
          } else if (item.plainLyrics) {
            score += 25;
          }

          // 5. Strict Studio Duration Closeness Lock
          // Note: QQ Music floors track duration (317.69s -> 317s) while iTunes/YouTube rounds (318s),
          // so |diff| <= 1.2s is an exact 1:1 studio master match.
          if (duration > 0 && item.duration > 0) {
            const diff = Math.abs(item.duration - duration);
            if (diff <= 1.2) score += 240;
            else if (diff <= 2.2) score += 195;
            else if (diff <= 3.5) score += 110;
            else if (diff <= 5.5) score += 30;
            else {
              score -= Math.min(380, 120 + Math.round(diff * 14));
              // If an exact studio-duration synced LRC exists (e.g. Flow G Rapstar 219s on QQ),
              // hard-disqualify Music Video LRCs that are > 5.5s off (e.g. 249s MV on LRCLIB).
              if (hasExactStudioSynced) {
                score -= 450;
              }
            }
          }

          // 6. Multi-Provider Vocal-Onset Consensus Guard:
          // Penalize LRC files that prematurely tag a video title card at < 2.0s followed by a long > 6.5s gap
          // when consensus studio LRCs start vocals after the instrumental intro (>= 4.0s).
          if (parsedSynced.length > 1 && firstTime >= 0 && firstTime < 2.0 && firstGap >= 6.5) {
            if (hasConsensusIntro) {
              score -= 220;
            } else {
              score -= 85;
            }
          }

          // Reward cross-provider vocal-onset agreement within ±1.5s
          if (parsedSynced.length > 2 && consensusFirstTime >= 0 && firstTime >= 0) {
            const onsetDiff = Math.abs(firstTime - consensusFirstTime);
            if (onsetDiff <= 1.5) {
              score += 110;
            } else if (onsetDiff > 4.0) {
              score -= 150;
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
        const rawPlain =
          data.plainLyrics ||
          (syncedLrc.length > 0 ? syncedLrc.map((l) => l.text).join("\n") : "");
        const plain = sanitizePlainLyrics(rawPlain, title, cleanArtist);
        const found = syncedLrc.length > 0 || plain.length > 0;
        const lrcDuration = Number(data.duration) > 0 ? Number(data.duration) : undefined;
        const providerSource = data._provider || "lrclib";

        if (syncedLrc.length > 0 && lrcDuration) {
          (syncedLrc[0] as any).lrcDuration = lrcDuration;
        }

        const result: LyricsResponse = {
          found,
          synced: syncedLrc,
          plain,
          ...(lrcDuration ? { lrcDuration } : {}),
          source: providerSource,
          cached: false,
        };

        // Only persist in PostgreSQL cache when found is true
        if (found) {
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
