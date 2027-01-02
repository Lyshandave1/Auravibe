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
  // Per official LRC spec, positive [offset:+ms] shifts timestamps EARLIER (subtract offsetSec)
  return Math.max(0, min * 60 + sec + frac / 1000 - offsetSec);
}

const CYRILLIC_HOMOGLYPH_MAP: Record<string, string> = {
  а: "a",
  е: "e",
  і: "i",
  о: "o",
  р: "p",
  с: "c",
  у: "y",
  х: "x",
  А: "A",
  В: "B",
  Е: "E",
  І: "I",
  К: "K",
  М: "M",
  Н: "H",
  О: "O",
  Р: "P",
  С: "C",
  Т: "T",
  Х: "X",
};

function normalizeLyricRawChars(str = ""): string {
  if (!str) return "";
  return (
    str
      // Normalize Genius \u2005 four-per-em spaces, NBSP, ideographic & thin spaces to standard ASCII space
      .replace(/[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g, " ")
      // Strip zero-width invisible joiners/BOMs
      .replace(/[\u200B-\u200D\uFEFF]/g, "")
      // Convert Cyrillic homoglyph typos (e.g. "doubl\u0435XL", "fad\u0435s") only when adjacent to Latin letters
      .replace(
        /([A-Za-z])([аеіорсухАВЕІКМНОРСТХ]+)|([аеіорсухАВЕІКМНОРСТХ]+)(?=[A-Za-z])/g,
        (_m, latPrefix, cyrAfter, cyrBefore) => {
          if (latPrefix && cyrAfter) {
            const fixed = Array.from(String(cyrAfter))
              .map((ch) => CYRILLIC_HOMOGLYPH_MAP[ch] || ch)
              .join("");
            return `${latPrefix}${fixed}`;
          }
          if (cyrBefore) {
            return Array.from(String(cyrBefore))
              .map((ch) => CYRILLIC_HOMOGLYPH_MAP[ch] || ch)
              .join("");
          }
          return _m;
        }
      )
  );
}

function normalizeLyricLineSpacing(str = ""): string {
  if (!str) return "";
  return normalizeLyricRawChars(str)
    // Missing space after ? ! ; : before a word or quote (e.g. "gawin?Bakit" -> "gawin? Bakit")
    .replace(/([!?;:])([A-Za-z\u00C0-\u024F"“'(\[])/g, "$1 $2")
    // Missing space after comma between words (e.g. "girlfriend,she's" -> "girlfriend, she's"), preserving 1,000
    .replace(/([A-Za-z\u00C0-\u024F)'"”]),([A-Za-z\u00C0-\u024F"“'(])/g, "$1, $2")
    // Missing space after sentence period (2+ lowercase letters before dot + uppercase start)
    .replace(/([a-z\u00DF-\u024F]{2,})\.([A-Z\u00C0-\u00DE])/g, "$1. $2")
    // Glued lowercase word + pronoun "I" / "I'm" / "I'll" / "I've" / "I'd" (e.g. "rememberI" -> "remember I")
    .replace(/\b([A-Za-z\u00C0-\u024F]*[a-z\u00DF-\u024F])(I(?:\b|'(?:m|ll|ve|d)\b))/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
}

function shouldForceSplitLyricTokens(prevText: string, nextCleanTxt: string): boolean {
  if (!prevText || !nextCleanTxt) return false;

  // 1. Previous token already ends with clause-closing punctuation and next starts a new word
  if (
    /[,!?;:.\)\]\}”"]$/.test(prevText) &&
    /^[A-Za-z0-9\u00C0-\u024F"“'(\[]/.test(nextCleanTxt)
  ) {
    return true;
  }

  // 2. Lowercase ending followed immediately by Uppercase token (e.g. "double" + "XL", "remember" + "I")
  // Preserve legitimate internal-capitalization prefixes (McDonald, MacBook, iPhone, YouTube, DeLa)
  if (/[a-z\u00DF-\u024F]$/.test(prevText) && /^[A-Z\u00C0-\u00DE]/.test(nextCleanTxt)) {
    if (/^(?:Mc|Mac|De|La|Le|Van|Von|Fitz|O'|D')$/.test(prevText)) {
      return false;
    }
    if (/^(?:iPhone|iPad|iPod|iMac|eBay|YouTube|TikTok|PlayStation|SoundCloud)s?$/i.test(prevText + nextCleanTxt)) {
      return false;
    }
    return true;
  }

  return false;
}

function decodeHtmlEntities(str = ""): string {
  if (!str) return "";
  const normalized = normalizeLyricRawChars(str);
  if (!normalized.includes("&")) return normalized;
  return normalized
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

    // Parse inline Enhanced LRC word tags (<mm:ss.xx>word) if present, merging sub-word syllables accurately
    let parsedWords: SyncedLyricWord[] | undefined;
    if (/<(\d{2}):(\d{2})\.?(\d{1,3})?>/.test(bodyPart)) {
      const rawWords: Array<SyncedLyricWord & { _closed?: boolean }> = [];
      wordTagRegex.lastIndex = 0;
      let wMatch;
      while ((wMatch = wordTagRegex.exec(bodyPart)) !== null) {
        const wTime = parseTimeTag(wMatch[1], wMatch[2], wMatch[3], offsetSec);
        const rawSegment = normalizeLyricRawChars(wMatch[4] || "");
        const wText = rawSegment.trim();
        const startsWithSpace = /^\s/.test(rawSegment);
        const endsWithSpace = /\s$/.test(rawSegment);
        const isPurePunct = Boolean(wText) && /^[,.;:!?\)\]\}”'"—–-]+$/.test(wText);

        if (!wText) {
          if (rawWords.length > 0) {
            const last = rawWords[rawWords.length - 1];
            if (!last.endTime) last.endTime = wTime;
            if (/\s/.test(rawSegment)) last._closed = true;
          }
          continue;
        }

        if (
          rawWords.length > 0 &&
          (isPurePunct ||
            (!startsWithSpace &&
              !rawWords[rawWords.length - 1]._closed &&
              !shouldForceSplitLyricTokens(rawWords[rawWords.length - 1].text, wText)))
        ) {
          const prev = rawWords[rawWords.length - 1];
          prev.text = `${prev.text}${wText}`;
          prev._closed = endsWithSpace;
        } else {
          if (rawWords.length > 0 && !rawWords[rawWords.length - 1].endTime) {
            rawWords[rawWords.length - 1].endTime = wTime;
          }
          rawWords.push({ time: wTime, text: wText, _closed: endsWithSpace });
        }
      }
      for (let i = 0; i < rawWords.length - 1; i++) {
        if (!rawWords[i].endTime) {
          rawWords[i].endTime = rawWords[i + 1].time;
        }
      }
      if (rawWords.length > 0) {
        parsedWords = rawWords.map(({ time, endTime, text }) => ({
          time,
          ...(endTime ? { endTime } : {}),
          text: normalizeLyricLineSpacing(text),
        }));
      }
    }

    const text =
      parsedWords && parsedWords.length > 0
        ? normalizeLyricLineSpacing(parsedWords.map((w) => w.text).join(" "))
        : normalizeLyricLineSpacing(
            bodyPart
              .replace(/<\d{2}:\d{2}\.?\d{0,3}>/g, " ")
              .replace(/\[\d{2}:\d{2}\.?\d{0,3}\]/g, " ")
              .replace(/\s*\^.*$/, "")
          );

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
    .map((l) => normalizeLyricLineSpacing(l))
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
  return normalizeLyricRawChars(str)
    .replace(/\s*[\(\[].*?[\)\]]/g, "")
    .replace(/\s+[-–—]\s*(?:remaster(?:ed)?(?:\s+\d{4})?|single(?:\s+version)?|album\s+version|deluxe.*|explicit|clean|official.*)$/i, "")
    .replace(/\s+\b(?:feat\b\.?|featuring\b|ft\b\.?)\s+.*$/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9\u00C0-\u024F\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isExactOrQualifiedLyricTitleMatch(
  candidateTitle: string,
  targetCleanTitle: string
): { exact: boolean; matched: boolean } {
  const normCand = normalizeLyricTitle(candidateTitle);
  const normTarget = normalizeLyricTitle(targetCleanTitle);
  if (!normCand || !normTarget) return { exact: false, matched: false };
  if (normCand === normTarget) return { exact: true, matched: true };

  // Allow hyphenated subtitle editions (e.g. "Style - Taylor's Version") ONLY on full word boundaries,
  // preventing substring collisions like "Freestyle" or "Out of Style" matching "Style"!
  const dashBase = normalizeLyricTitle(candidateTitle.split(/\s+[-–—:]\s+/)[0] || "");
  if (dashBase && dashBase === normTarget) {
    return { exact: false, matched: true };
  }
  return { exact: false, matched: false };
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

const COVER_OR_KARAOKE_LYRIC_ARTIST_REGEX =
  /\b(karaoke|8\s*-?\s*bit|ukulele\s+boys|piano\s+bar|soundwaves|charttraxx|party\s+tyme|amazing\s+karaoke|backing\s+business|hit\s+crew|countdown\s+singers|starlite|ameritz|done\s+again|sunfly|zoom\s+karaoke|sing\s+king|tribute|string\s+quartet|vitamin\s+string|rockabye|lullaby|music\s+box|chiptune|cover\s+band|session\s+players|群星)\b/i;

function isLyricArtistMatched(candidateArtist: string, targetArtist: string): boolean {
  const normCand = normalizeLyricTitle(candidateArtist);
  const normTarget = normalizeLyricTitle(targetArtist);
  if (!normCand || !normTarget) return false;
  if (normCand === normTarget) return true;
  const candCompact = normCand.replace(/\s+/g, "");
  const targetCompact = normTarget.replace(/\s+/g, "");
  if (candCompact.length >= 3 && candCompact === targetCompact) return true;
  const escTarget = normTarget.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escCand = normCand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (new RegExp(`\\b${escTarget}\\b`, "i").test(normCand)) return true;
  if (normCand.length >= 3 && new RegExp(`\\b${escCand}\\b`, "i").test(normTarget)) return true;
  return false;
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

function extractAlphaNumSeq(str = ""): string {
  return normalizeLyricRawChars(str)
    .toLowerCase()
    .replace(/[^a-z0-9\u00C0-\u024F]/g, "");
}

function computeReferenceWordBoundaries(
  lineStartSec: number,
  yrcAlphaNum: string,
  referenceLrcLines?: SyncedLyricLine[]
): Set<number> | null {
  if (!yrcAlphaNum || !referenceLrcLines || referenceLrcLines.length === 0) return null;
  let bestRef: SyncedLyricLine | null = null;
  let bestTimeDiff = Infinity;

  for (const ref of referenceLrcLines) {
    const diff = Math.abs(ref.time - lineStartSec);
    if (diff <= 2.2 && diff < bestTimeDiff) {
      if (extractAlphaNumSeq(ref.text) === yrcAlphaNum) {
        bestRef = ref;
        bestTimeDiff = diff;
      }
    }
  }

  if (!bestRef) {
    for (const ref of referenceLrcLines) {
      if (extractAlphaNumSeq(ref.text) === yrcAlphaNum) {
        bestRef = ref;
        break;
      }
    }
  }

  if (!bestRef?.text) return null;

  const boundaries = new Set<number>();
  let cursor = 0;
  const refTokens = normalizeLyricLineSpacing(bestRef.text).split(/\s+/).filter(Boolean);
  for (const tok of refTokens) {
    const len = extractAlphaNumSeq(tok).length;
    if (len > 0) {
      cursor += len;
      boundaries.add(cursor);
    }
  }
  return boundaries.size > 0 ? boundaries : null;
}

// Parse NetEase Cloud Music YRC millisecond word-by-word format:
// [lineStartMs,lineDurMs](wordStartMs,wordDurMs,0)Word (wordStartMs,wordDurMs,0)next
export function parseYrc(
  yrcText: string,
  trackTitle = "",
  artistName = "",
  referenceLrcLines?: SyncedLyricLine[]
): SyncedLyricLine[] {
  if (!yrcText) return [];
  const normalizedYrc = decodeHtmlEntities(yrcText);
  const lines = normalizedYrc.split("\n");
  const synced: SyncedLyricLine[] = [];
  const lineHeaderRegex = /^\[(\d+),(\d+)\](.*)$/;
  const wordTokenRegex = /\((\d+),(\d+),\d+\)([^\(]*)/g;
  const normT = normalizeLyricTitle(trackTitle);
  const normA = normalizeLyricTitle(artistName);

  for (const rawLine of lines) {
    const lineNoCr = rawLine.replace(/[\r\n]+$/, "");
    const trimmedCheck = lineNoCr.trim();
    if (!trimmedCheck || trimmedCheck.startsWith("{")) continue; // Skip JSON credit metadata lines
    const hMatch = lineNoCr.trimStart().match(lineHeaderRegex);
    if (!hMatch) continue;

    const lineStartSec = Math.round((parseInt(hMatch[1], 10) / 1000) * 1000) / 1000;
    const lineDurSec = Math.round((parseInt(hMatch[2], 10) / 1000) * 1000) / 1000;
    const lineEndSec = Math.round((lineStartSec + lineDurSec) * 1000) / 1000;
    const body = hMatch[3];

    const lineHasLatin = /[A-Za-z]/.test(body);
    const rawTokens: Array<{ start: number; end: number; rawText: string }> = [];
    wordTokenRegex.lastIndex = 0;
    let wMatch;
    while ((wMatch = wordTokenRegex.exec(body)) !== null) {
      const wStart = Math.round((parseInt(wMatch[1], 10) / 1000) * 1000) / 1000;
      const wDur = Math.max(0.02, Math.round((parseInt(wMatch[2], 10) / 1000) * 1000) / 1000);
      const wEnd = Math.round((wStart + wDur) * 1000) / 1000;
      let rawText = normalizeLyricRawChars(wMatch[3] || "");
      // Convert isolated single-token Cyrillic homoglyph syllables (e.g. "(81610,210,0)\u0435" in "doubl\u0435XL") on Latin lines
      if (lineHasLatin && rawText) {
        rawText = rawText.replace(
          /[аеіорсухАВЕІКМНОРСТХ]/g,
          (ch) => CYRILLIC_HOMOGLYPH_MAP[ch] || ch
        );
      }
      if (rawText) {
        rawTokens.push({ start: wStart, end: wEnd, rawText });
      }
    }

    if (rawTokens.length === 0) continue;

    const lineAlphaNum = extractAlphaNumSeq(rawTokens.map((t) => t.rawText).join(""));
    const refBoundaries = computeReferenceWordBoundaries(
      lineStartSec,
      lineAlphaNum,
      referenceLrcLines
    );

    // Merge true syllable/punctuation fragments while preserving standalone pause spaces & reference LRC word boundaries
    const mergedWords: Array<SyncedLyricWord & { _closed?: boolean }> = [];
    let consumedAlphaNum = 0;

    for (const tok of rawTokens) {
      const cleanTxt = tok.rawText.trim();
      const endsWithSpace = /\s$/.test(tok.rawText);
      const startsWithSpace = /^\s/.test(tok.rawText);
      const isPurePunct = Boolean(cleanTxt) && /^[,.;:!?\)\]\}”'"—–-]+$/.test(cleanTxt);

      // Standalone whitespace pause token (e.g. "(35320,210,0) " between "remember" and "I"):
      // Close the previous word so the next token NEVER glues onto it!
      if (!cleanTxt) {
        if (/\s/.test(tok.rawText) && mergedWords.length > 0) {
          mergedWords[mergedWords.length - 1]._closed = true;
        }
        continue;
      }

      const tokAlphaLen = extractAlphaNumSeq(cleanTxt).length;
      const prev = mergedWords.length > 0 ? mergedWords[mergedWords.length - 1] : null;
      const splitByRefLrc = Boolean(
        !isPurePunct &&
          tokAlphaLen > 0 &&
          consumedAlphaNum > 0 &&
          refBoundaries &&
          refBoundaries.has(consumedAlphaNum)
      );
      const splitByHeuristic = Boolean(
        prev && !isPurePunct && shouldForceSplitLyricTokens(prev.text, cleanTxt)
      );

      if (
        prev &&
        (isPurePunct ||
          (!startsWithSpace && !prev._closed && !splitByRefLrc && !splitByHeuristic))
      ) {
        prev.text = `${prev.text}${cleanTxt}`;
        prev.endTime = Math.max(prev.endTime || prev.time, tok.end);
        prev._closed = endsWithSpace || /[!?.;:]$/.test(cleanTxt);
      } else {
        // Post-split safety: if cleanTxt itself contains an internal glued boundary like "girlfriend,she's",
        // split it proportionally across tok.start..tok.end so each word renders & highlights cleanly
        const normalizedParts = normalizeLyricLineSpacing(cleanTxt).split(/\s+/).filter(Boolean);
        if (normalizedParts.length > 1) {
          const totalChars = Math.max(1, normalizedParts.reduce((sum, p) => sum + p.length, 0));
          let subStart = tok.start;
          const totalDur = Math.max(0.04, tok.end - tok.start);
          normalizedParts.forEach((part, pIdx) => {
            const partDur = (part.length / totalChars) * totalDur;
            const subEnd =
              pIdx === normalizedParts.length - 1
                ? tok.end
                : Math.round((subStart + partDur) * 1000) / 1000;
            mergedWords.push({
              time: subStart,
              endTime: Math.max(subStart + 0.02, subEnd),
              text: part,
              _closed: pIdx < normalizedParts.length - 1 ? true : endsWithSpace,
            });
            subStart = subEnd;
          });
        } else {
          mergedWords.push({
            time: tok.start,
            endTime: tok.end,
            text: cleanTxt,
            _closed: endsWithSpace,
          });
        }
      }

      consumedAlphaNum += tokAlphaLen;
    }

    const cleanWords: SyncedLyricWord[] = mergedWords.map(({ time, endTime, text }) => ({
      time,
      endTime,
      text: text.trim(),
    }));

    const fullText = normalizeLyricLineSpacing(cleanWords.map((w) => w.text).join(" "));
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
  duration = 0,
  album = ""
): Promise<NetEaseFetchResult> {
  try {
    const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]/g, "").trim() || title;
    const cleanArtist = stripLyricCollaborators(artist);
    const targetArtist = cleanArtist.toLowerCase();
    const lowerReqTitle = title.toLowerCase();
    const reqWantsTv = /\btaylors?\s+version\b/i.test(`${title} ${album}`);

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
      if (Number(s.originCoverType) === 2 && !/\bcover\b/i.test(lowerReqTitle)) continue;
      if (s.noCopyrightRcmd) continue;

      const sTitle = String(s.name || "");
      const lowerSTitle = sTitle.toLowerCase();
      const sArtists: string[] = Array.isArray(s.ar)
        ? s.ar.map((a: any) => String(a.name || "").trim()).filter(Boolean)
        : [];
      const sDurSec = s.dt ? Math.round(Number(s.dt) / 1000) : 0;

      if (
        !/\b(cover|karaoke|tribute)\b/i.test(lowerReqTitle) &&
        sArtists.some((a) => COVER_OR_KARAOKE_LYRIC_ARTIST_REGEX.test(a))
      ) {
        continue;
      }

      const titleMatch = isExactOrQualifiedLyricTitleMatch(sTitle, cleanTitle);
      if (!titleMatch.matched) continue;
      const artistMatched = sArtists.some((a) => isLyricArtistMatched(a, targetArtist));
      if (!artistMatched) continue;

      let score = titleMatch.exact ? 120 : 85;
      const itemHasTv = /\btaylors?\s+version\b/i.test(`${lowerSTitle} ${String(s.al?.name || "").toLowerCase()}`);
      if (reqWantsTv === itemHasTv) score += 45;
      else score -= 90;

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

    let lrcCandidate: any | null = null;
    let parsedCompanionLrc: SyncedLyricLine[] = [];
    const lrcRaw = lyrRes?.data?.lrc?.lyric;
    if (lrcRaw && typeof lrcRaw === "string" && /\[\d{2}:\d{2}/.test(lrcRaw)) {
      parsedCompanionLrc = parseLrc(lrcRaw, title, cleanArtist);
      if (parsedCompanionLrc.length >= 4) {
        lrcCandidate = {
          id: `netease_${bestSong.id}`,
          trackName: String(bestSong.name || title),
          artistName: artistJoined,
          albumName: String(bestSong.al?.name || ""),
          duration: lrcDuration,
          syncedLyrics: lrcRaw,
          plainLyrics: parsedCompanionLrc.map((l) => l.text).join("\n"),
          _provider: "netease-lrc",
        };
      }
    }

    let yrcCandidate: { synced: SyncedLyricLine[]; plain: string; lrcDuration: number } | null = null;
    const yrcRaw = lyrRes?.data?.yrc?.lyric;
    if (yrcRaw && typeof yrcRaw === "string") {
      const parsedYrc = parseYrc(yrcRaw, title, cleanArtist, parsedCompanionLrc);
      if (parsedYrc.length >= 4) {
        yrcCandidate = {
          synced: parsedYrc,
          plain: parsedYrc.map((l) => l.text).join("\n"),
          lrcDuration,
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
      const sSingers: string[] = Array.isArray(s.singer)
        ? s.singer.map((a: any) => normalizeLyricTitle(String(a.name || "")))
        : [];
      const sDurSec = Number(s.interval || 0);

      if (!s.songmid) continue;
      const qqTitleMatch = isExactOrQualifiedLyricTitleMatch(sTitle, cleanTitle);
      if (!qqTitleMatch.matched) continue;

      const artistMatched = sSingers.some((a) => a && isLyricArtistMatched(a, targetArtist));
      if (!artistMatched) continue;

      let score = qqTitleMatch.exact ? 120 : 85;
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
  refresh = false,
  album = ""
): Promise<LyricsResponse> {
  const effectiveDuration = await resolveCanonicalTrackDuration(title, artist, duration);
  const durBucket = effectiveDuration > 0 ? Math.round(effectiveDuration) : 0;
  const tvTag = /\btaylors?\s+version\b/i.test(`${title} ${album}`) ? "|tv" : "";
  const key = `v9:${artist}|${title}|${durBucket}${tvTag}`.toLowerCase().trim();
  const overrideKey = `v9:override:${artist}|${title}${tvTag}`.toLowerCase().trim();

  if (!legacyLyricsCachePurged) {
    legacyLyricsCachePurged = true;
    try {
      await db.delete(lyricsCache).where(sql`${lyricsCache.key} NOT LIKE 'v9:%'`);
    } catch {
      // Ignore cleanup error
    }
  }

  if (!refresh && inFlightLyricsRequests.has(key)) {
    return inFlightLyricsRequests.get(key)!;
  }

  const promise = fetchLyricsInternal(key, overrideKey, title, artist, effectiveDuration, refresh, album);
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
  overrideKey: string,
  title: string,
  artist: string,
  duration = 0,
  refresh = false,
  album = ""
): Promise<LyricsResponse> {
  // 1. Always check authoritative manual override (duration-independent) first
  try {
    const cleanOverrideTitle = title.replace(/\s*[\(\[].*?[\)\]]/g, "").trim() || title;
    const cleanOverrideArtist = stripLyricCollaborators(artist);
    const tvTag = /\btaylors?\s+version\b/i.test(`${title} ${album}`) ? "|tv" : "";
    const altOverrideKey = `v9:override:${cleanOverrideArtist}|${cleanOverrideTitle}${tvTag}`
      .toLowerCase()
      .trim();

    const overrideRow =
      (await db.query.lyricsCache.findFirst({ where: eq(lyricsCache.key, overrideKey) })) ||
      (altOverrideKey !== overrideKey
        ? await db.query.lyricsCache.findFirst({ where: eq(lyricsCache.key, altOverrideKey) })
        : undefined);

    if (overrideRow && overrideRow.found) {
      const syncedArr = (overrideRow.synced as SyncedLyricLine[]) || [];
      if (syncedArr.length > 0) {
        const savedLrcDur = Number((syncedArr[0] as any)?.lrcDuration || 0);
        return {
          found: true,
          synced: syncedArr,
          plain: overrideRow.plain || "",
          ...(savedLrcDur > 0 ? { lrcDuration: savedLrcDur } : {}),
          source: "override",
          cached: true,
        };
      }
    }
  } catch {
    // Proceed to standard cache/provider lookup on error
  }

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
    const targetArtist = cleanArtist.toLowerCase();
    const lowerRequestedTitle = title.toLowerCase();

    // Query LRCLIB, NetEase (YRC + LRC), and QQ Music Synced LRC in parallel with Early-Exit Racing:
    // As soon as NetEase YRC word-sync OR LRCLIB synced lyrics resolve, give slower providers a balanced
    // grace window (900ms for 2-step NetEase YRC word-sync) instead of blocking on a multi-second timeout.
    const lrclibPromise = lrclibGetWithRetry("https://lrclib.net/api/search", {
      q: `${cleanArtist} ${cleanTitle}`,
    });
    const netEasePromise = fetchNetEaseWordSyncedLyrics(title, artist, duration, album);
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
      graceWait<any>(lrclibPromise, 500, null),
      graceWait<NetEaseFetchResult>(netEasePromise, 2500, { yrcCandidate: null, lrcCandidate: null }),
      graceWait<any[]>(qqPromise, 600, []),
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

    // Fallback secondary search if pool is still empty (handles parentheticals or diacritic/stylized names like DENȲ)
    const asciiArtist = cleanArtist.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (
      poolMap.size === 0 &&
      (cleanTitle.toLowerCase() !== title.toLowerCase() || asciiArtist !== cleanArtist)
    ) {
      const altSearch = await axios
        .get("https://lrclib.net/api/search", {
          params: { q: `${asciiArtist} ${cleanTitle}` },
          headers: LRCLIB_HEADERS,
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
        if (!isExactOrQualifiedLyricTitleMatch(c.item.trackName || "", cleanTitle).matched) {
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
          if (!isExactOrQualifiedLyricTitleMatch(c.item.trackName || "", cleanTitle).matched) {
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
          const normItemArtist = normalizeLyricTitle(item.artistName || "");
          const normTargetArtist = normalizeLyricTitle(cleanArtist);

          // 1. Strict title verification (prevents substring false matches like "Freestyle" for "Style")
          const itemTitleMatch = isExactOrQualifiedLyricTitleMatch(
            item.trackName || "",
            cleanTitle
          );

          if (itemTitleMatch.exact) {
            score += 130;
          } else if (itemTitleMatch.matched) {
            score += 80;
          } else {
            return { ...c, score: -9999 };
          }

          // 2. Strict word-boundary artist verification & cover/karaoke artist rejection
          if (
            !/\b(cover|karaoke|tribute)\b/i.test(lowerRequestedTitle) &&
            COVER_OR_KARAOKE_LYRIC_ARTIST_REGEX.test(lowerItemArtist)
          ) {
            return { ...c, score: -9999 };
          }
          if (lowerItemArtist === targetArtist || normItemArtist === normTargetArtist) {
            score += 95;
          } else if (
            isLyricArtistMatched(item.artistName || "", cleanArtist) ||
            isLyricArtistMatched(item.trackName || "", cleanArtist)
          ) {
            score += 75;
          } else {
            score -= 220;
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
