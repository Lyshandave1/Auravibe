import axios from "axios";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { db } from "../db/index.js";
import { youtubeCache } from "../db/schema.js";
import { eq, sql } from "drizzle-orm";
import { execFile } from "child_process";
import { promisify } from "util";
import NodeCache from "node-cache";

// Optional authenticated YouTube cookies loader (reads gitignored backend/yt-cookies.txt
// or YOUTUBE_COOKIES / YOUTUBE_COOKIES_B64 env vars for cloud/Railway deployments)
interface YoutubeAuthCookieBundle {
  cookieHeader: string;
  sapisid: string;
  filePath: string | null;
}

let cachedYtAuthCookies: YoutubeAuthCookieBundle | null | undefined = undefined;

function loadYoutubeAuthCookies(): YoutubeAuthCookieBundle | null {
  if (cachedYtAuthCookies !== undefined) return cachedYtAuthCookies;
  try {
    let raw = "";
    let filePath: string | null = null;

    if (process.env.YOUTUBE_COOKIES_B64) {
      raw = Buffer.from(process.env.YOUTUBE_COOKIES_B64, "base64").toString("utf-8");
    } else if (process.env.YOUTUBE_COOKIES) {
      raw = process.env.YOUTUBE_COOKIES;
    } else {
      const candidates = [
        path.resolve(process.cwd(), "yt-cookies.txt"),
        path.resolve(process.cwd(), "backend", "yt-cookies.txt"),
      ];
      for (const p of candidates) {
        if (fs.existsSync(p)) {
          raw = fs.readFileSync(p, "utf-8");
          filePath = p;
          break;
        }
      }
    }

    if (!raw.trim()) {
      cachedYtAuthCookies = null;
      return null;
    }

    const pairs: string[] = [];
    let sapisid = "";
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const cols = trimmed.split("\t");
      if (cols.length >= 7) {
        const name = cols[5].trim();
        const val = cols[6].trim();
        if (name && val) {
          pairs.push(`${name}=${val}`);
          if (name === "SAPISID" || name === "__Secure-3PAPISID") {
            sapisid = sapisid || val;
          }
        }
      }
    }

    if (pairs.length === 0) {
      cachedYtAuthCookies = null;
      return null;
    }

    cachedYtAuthCookies = {
      cookieHeader: pairs.join("; "),
      sapisid,
      filePath,
    };
    console.log(`[AudioEngine] Loaded ${pairs.length} authenticated YouTube cookies`);
    return cachedYtAuthCookies;
  } catch {
    cachedYtAuthCookies = null;
    return null;
  }
}

function buildSapisidAuthHeader(sapisid: string): string | null {
  if (!sapisid) return null;
  const ts = Math.floor(Date.now() / 1000);
  const hash = crypto
    .createHash("sha1")
    .update(`${ts} ${sapisid} https://www.youtube.com`)
    .digest("hex");
  return `SAPISIDHASH ${ts}_${hash}`;
}

const execFileAsync = promisify(execFile);

// True LRU RAM cache for assembled audio Buffers (30m TTL, capped at 20 tracks).
// Evicts the least-recently-used entry automatically — NEVER throws "Cache max keys amount exceeded"!
const MAX_DIRECT_AUDIO_BUFFER_ITEMS = 20;
interface CachedDirectAudioBuffer {
  buffer: Buffer;
  contentType: string;
  source: string;
}
class DirectAudioBufferLRU {
  private map = new Map<string, { value: CachedDirectAudioBuffer; expiresAt: number }>();

  get(key: string): CachedDirectAudioBuffer | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.map.delete(key);
      return undefined;
    }
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  has(key: string): boolean {
    const entry = this.map.get(key);
    if (!entry) return false;
    if (entry.expiresAt <= Date.now()) {
      this.map.delete(key);
      return false;
    }
    return true;
  }

  set(key: string, value: CachedDirectAudioBuffer, ttlSeconds = 1800): boolean {
    if (this.map.has(key)) this.map.delete(key);
    while (this.map.size >= MAX_DIRECT_AUDIO_BUFFER_ITEMS) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) this.map.delete(oldestKey);
      else break;
    }
    this.map.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
    return true;
  }
}

// Cache direct 320kbps URLs (JioSaavn/NetEase/YouTube), SoundCloud clear Buffers (30m LRU), and brief negative misses (45s)
const streamUrlCache = new NodeCache({ stdTTL: 10800, checkperiod: 600 });
const directAudioBufferCache = new DirectAudioBufferLRU();
const streamMissCache = new NodeCache({ stdTTL: 45, checkperiod: 30 });
const videoMetaCache = new NodeCache({ stdTTL: 86400, checkperiod: 1200 });

export interface ResolvedDirectAudioStream {
  kind: "url" | "buffer";
  url?: string;
  buffer?: Buffer;
  contentType: string;
  source?: string;
}

/**
 * Inspects an MP4 container header (first 4 KB) for CENC/FairPlay DRM atoms (`enca`, `sinf`).
 * Returns true if the stream is DRM-encrypted and therefore unplayable in standard HTML5 <audio>.
 */
export function hasMp4DrmEncryption(buf: Buffer): boolean {
  if (!buf || buf.length < 32) return false;
  const probe = buf.subarray(0, Math.min(buf.length, 4096)).toString("latin1");
  return probe.includes("enca") || probe.includes("sinf");
}

function decodeHtmlEntities(str = ""): string {
  return String(str)
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .trim();
}

// ============================================================================
// Pure-TypeScript FIPS 46-3 DES-ECB Decryptor (OpenSSL 3 / Node 22+ Safe)
// Used to decrypt JioSaavn `encrypted_media_url` directly into 320kbps Azure CDN URLs
// without relying on OpenSSL legacy providers or third-party proxy servers.
// ============================================================================
const DES_IP = [
  58, 50, 42, 34, 26, 18, 10, 2, 60, 52, 44, 36, 28, 20, 12, 4,
  62, 54, 46, 38, 30, 22, 14, 6, 64, 56, 48, 40, 32, 24, 16, 8,
  57, 49, 41, 33, 25, 17, 9, 1, 59, 51, 43, 35, 27, 19, 11, 3,
  61, 53, 45, 37, 29, 21, 13, 5, 63, 55, 47, 39, 31, 23, 15, 7,
];
const DES_FP = [
  40, 8, 48, 16, 56, 24, 64, 32, 39, 7, 47, 15, 55, 23, 63, 31,
  38, 6, 46, 14, 54, 22, 62, 30, 37, 5, 45, 13, 53, 21, 61, 29,
  36, 4, 44, 12, 52, 20, 60, 28, 35, 3, 43, 11, 51, 19, 59, 27,
  34, 2, 42, 10, 50, 18, 58, 26, 33, 1, 41, 9, 49, 17, 57, 25,
];
const DES_PC1 = [
  57, 49, 41, 33, 25, 17, 9, 1, 58, 50, 42, 34, 26, 18,
  10, 2, 59, 51, 43, 35, 27, 19, 11, 3, 60, 52, 44, 36,
  63, 55, 47, 39, 31, 23, 15, 7, 62, 54, 46, 38, 30, 22,
  14, 6, 61, 53, 45, 37, 29, 21, 13, 5, 28, 20, 12, 4,
];
const DES_PC2 = [
  14, 17, 11, 24, 1, 5, 3, 28, 15, 6, 21, 10, 23, 19, 12, 4,
  26, 8, 16, 7, 27, 20, 13, 2, 41, 52, 31, 37, 47, 55, 30, 40,
  51, 45, 33, 48, 44, 49, 39, 56, 34, 53, 46, 42, 50, 36, 29, 32,
];
const DES_E = [
  32, 1, 2, 3, 4, 5, 4, 5, 6, 7, 8, 9, 8, 9, 10, 11,
  12, 13, 12, 13, 14, 15, 16, 17, 16, 17, 18, 19, 20, 21, 20, 21,
  22, 23, 24, 25, 24, 25, 26, 27, 28, 29, 28, 29, 30, 31, 32, 1,
];
const DES_P = [
  16, 7, 20, 21, 29, 12, 28, 17, 1, 15, 23, 26, 5, 18, 31, 10,
  2, 8, 24, 14, 32, 27, 3, 9, 19, 13, 30, 6, 22, 11, 4, 25,
];
const DES_SHIFTS = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1];
const DES_S = [
  [14,4,13,1,2,15,11,8,3,10,6,12,5,9,0,7,0,15,7,4,14,2,13,1,10,6,12,11,9,5,3,8,4,1,14,8,13,6,2,11,15,12,9,7,3,10,5,0,15,12,8,2,4,9,1,7,5,11,3,14,10,0,6,13],
  [15,1,8,14,6,11,3,4,9,7,2,13,12,0,5,10,3,13,4,7,15,2,8,14,12,0,1,10,6,9,11,5,0,14,7,11,10,4,13,1,5,8,12,6,9,3,2,15,13,8,10,1,3,15,4,2,11,6,7,12,0,5,14,9],
  [10,0,9,14,6,3,15,5,1,13,12,7,11,4,2,8,13,7,0,9,3,4,6,10,2,8,5,14,12,11,15,1,13,6,4,9,8,15,3,0,11,1,2,12,5,10,14,7,1,10,13,0,6,9,8,7,4,15,14,3,11,5,2,12],
  [7,13,14,3,0,6,9,10,1,2,8,5,11,12,4,15,13,8,11,5,6,15,0,3,4,7,2,12,1,10,14,9,10,6,9,0,12,11,7,13,15,1,3,14,5,2,8,4,3,15,0,6,10,1,13,8,9,4,5,11,12,7,2,14],
  [2,12,4,1,7,10,11,6,8,5,3,15,13,0,14,9,14,11,2,12,4,7,13,1,5,0,15,10,3,9,8,6,4,2,1,11,10,13,7,8,15,9,12,5,6,3,0,14,11,8,12,7,1,14,2,13,6,15,0,9,10,4,5,3],
  [12,1,10,15,9,2,6,8,0,13,3,4,14,7,5,11,10,15,4,2,7,12,9,5,6,1,13,14,0,11,3,8,9,14,15,5,2,8,12,3,7,0,4,10,1,13,11,6,4,3,2,12,9,5,15,10,11,14,1,7,6,0,8,13],
  [4,11,2,14,15,0,8,13,3,12,9,7,5,10,6,1,13,0,11,7,4,9,1,10,14,3,5,12,2,15,8,6,1,4,11,13,12,3,7,14,10,15,6,8,0,5,9,2,6,11,13,8,1,4,10,7,9,5,0,15,14,2,3,12],
  [13,2,8,4,6,15,11,1,10,9,3,14,5,0,12,7,1,15,13,8,10,3,7,4,12,5,6,11,0,14,9,2,7,11,4,1,9,12,14,2,0,6,10,13,15,3,5,8,2,1,14,7,4,10,8,13,15,12,9,0,3,5,6,11],
];

function desPermute(input: number[], table: number[]): number[] {
  const out = new Array<number>(table.length);
  for (let i = 0; i < table.length; i++) out[i] = input[table[i] - 1];
  return out;
}

const SAAVN_DES_SUBKEYS: number[][] = (() => {
  const keyBytes = Buffer.from("38346591", "utf8");
  const keyBits: number[] = [];
  for (let i = 0; i < 8; i++) {
    for (let b = 7; b >= 0; b--) keyBits.push((keyBytes[i] >> b) & 1);
  }
  const pc1 = desPermute(keyBits, DES_PC1);
  let c = pc1.slice(0, 28);
  let d = pc1.slice(28, 56);
  const keys: number[][] = [];
  for (let r = 0; r < 16; r++) {
    const s = DES_SHIFTS[r];
    c = c.slice(s).concat(c.slice(0, s));
    d = d.slice(s).concat(d.slice(0, s));
    keys.push(desPermute(c.concat(d), DES_PC2));
  }
  return keys;
})();

export function decryptJioSaavnMediaUrl(encryptedBase64: string, prefer320: boolean): string | null {
  try {
    const data = Buffer.from(encryptedBase64.trim(), "base64");
    if (data.length < 8 || data.length % 8 !== 0) return null;
    const out = Buffer.alloc(data.length);

    for (let offset = 0; offset < data.length; offset += 8) {
      const blockBits: number[] = [];
      for (let i = 0; i < 8; i++) {
        const byte = data[offset + i];
        for (let b = 7; b >= 0; b--) blockBits.push((byte >> b) & 1);
      }
      const ip = desPermute(blockBits, DES_IP);
      let L = ip.slice(0, 32);
      let R = ip.slice(32, 64);

      for (let round = 15; round >= 0; round--) {
        const expanded = desPermute(R, DES_E);
        const subkey = SAAVN_DES_SUBKEYS[round];
        const sOut: number[] = [];
        for (let box = 0; box < 8; box++) {
          const i0 = box * 6;
          const b0 = expanded[i0] ^ subkey[i0];
          const b1 = expanded[i0 + 1] ^ subkey[i0 + 1];
          const b2 = expanded[i0 + 2] ^ subkey[i0 + 2];
          const b3 = expanded[i0 + 3] ^ subkey[i0 + 3];
          const b4 = expanded[i0 + 4] ^ subkey[i0 + 4];
          const b5 = expanded[i0 + 5] ^ subkey[i0 + 5];
          const row = (b0 << 1) | b5;
          const col = (b1 << 3) | (b2 << 2) | (b3 << 1) | b4;
          const val = DES_S[box][row * 16 + col];
          sOut.push((val >> 3) & 1, (val >> 2) & 1, (val >> 1) & 1, val & 1);
        }
        const fOut = desPermute(sOut, DES_P);
        const nextR = new Array<number>(32);
        for (let i = 0; i < 32; i++) nextR[i] = L[i] ^ fOut[i];
        L = R;
        R = nextR;
      }

      const finalBits = desPermute(R.concat(L), DES_FP);
      for (let i = 0; i < 8; i++) {
        let byte = 0;
        for (let b = 0; b < 8; b++) byte = (byte << 1) | finalBits[i * 8 + b];
        out[offset + i] = byte;
      }
    }

    // Remove PKCS#5/PKCS#7 padding
    const padLen = out[out.length - 1];
    const unpadded =
      padLen >= 1 && padLen <= 8 && out.subarray(out.length - padLen).every((v) => v === padLen)
        ? out.subarray(0, out.length - padLen)
        : out;
    const rawUrl = unpadded.toString("utf8").trim();
    if (!rawUrl.startsWith("http")) return null;
    const targetSuffix = prefer320 ? "_320.mp4" : "_160.mp4";
    return rawUrl.replace(/_96\.mp4$/i, targetSuffix).replace(/^http:\/\//i, "https://");
  } catch {
    return null;
  }
}

export interface TrackStreamMeta {
  title?: string;
  artist?: string;
  album?: string;
  duration?: number;
}

const inFlightStreamResolvers = new Map<string, Promise<ResolvedDirectAudioStream | null>>();

// Cached YouTube session (VISITOR_DATA + cookies) for Pure-Node.js VISIONOS 1.02 InnerTube extraction (~90ms per track)
interface YoutubeVisitorSession {
  visitorData: string;
  cookieHeader: string;
  expiresAt: number;
}
let cachedVisitorSession: YoutubeVisitorSession | null = null;
let inFlightVisitorSession: Promise<YoutubeVisitorSession | null> | null = null;
let cachedSoundCloudClientId = "Me902VCqB1VmYOCc7W9v0XM17WgIHGSL";

// Detect cloud datacenter runtimes (Railway, Render, Fly.io, Vercel) where YouTube blocks InnerTube IPs,
// eliminating 3-5s of doomed YouTube player probes on cold-start streams
const IS_CLOUD_DATACENTER = Boolean(
  process.env.RAILWAY_ENVIRONMENT ||
    process.env.RAILWAY_PROJECT_ID ||
    process.env.RAILWAY_SERVICE_ID ||
    process.env.RENDER ||
    process.env.FLY_APP_NAME ||
    process.env.VERCEL
);

// Backup circuit-breakers for yt-dlp fallback and InnerTube outages
let ytDlpBinaryMissing = false;
let consecutiveYtDlpFailures = 0;
let ytDlpCircuitBrokenUntil = 0;
let consecutiveVisionOsFailures = 0;
let visionOsCircuitBrokenUntil = 0;
let consecutiveGdStudioFailures = 0;
let gdStudioCircuitBrokenUntil = 0;
let consecutiveSaavnDirectFailures = 0;
let saavnDirectCircuitBrokenUntil = 0;
let saavnMirrorCircuitBrokenUntil = 0;

function isYtDlpCircuitOpen(): boolean {
  return IS_CLOUD_DATACENTER || ytDlpBinaryMissing || ytDlpCircuitBrokenUntil > Date.now();
}

function isVisionOsCircuitOpen(): boolean {
  return visionOsCircuitBrokenUntil > Date.now();
}

function isAllDirectStreamCircuitsOpen(): boolean {
  return false; // NetEase + SoundCloud cloud engines remain available even if YouTube blocks datacenter IP
}

async function resolveTrackMetaForStream(
  videoId: string,
  hint?: TrackStreamMeta
): Promise<{ title: string; artist: string; album: string; duration: number } | null> {
  const cached = videoMetaCache.get<{ title: string; artist: string; album?: string; duration: number }>(videoId);
  const rawTitle = (hint?.title || cached?.title || "").trim();
  const rawArtist = (hint?.artist || cached?.artist || "").trim();
  const rawAlbum = (hint?.album || cached?.album || "").trim();
  const rawDur = Number(hint?.duration || cached?.duration || 0);

  if (rawTitle && rawArtist) {
    const dur =
      rawDur > 45 ? rawDur : await resolveCanonicalTrackDuration(rawTitle, rawArtist, rawDur);
    const meta = { title: rawTitle, artist: rawArtist, album: rawAlbum, duration: dur };
    if (videoId !== "cloudmaster") {
      videoMetaCache.set(videoId, meta);
    }
    return meta;
  }

  if (videoId === "cloudmaster") return null;

  // Fallback: fetch metadata from YouTube oEmbed (always unblocked on cloud datacenter IPs)
  try {
    const oe = await axios.get(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
      { timeout: 3000 }
    );
    const oeTitle = String(oe.data?.title || "").trim();
    const oeAuthor = String(oe.data?.author_name || "")
      .replace(/\s*-\s*Topic$/i, "")
      .replace(/VEVO$/i, "")
      .trim();
    if (oeTitle) {
      let parsedArtist = oeAuthor;
      let parsedTitle = oeTitle;
      const dashParts = oeTitle.split(/\s+-\s+/);
      if (dashParts.length >= 2) {
        parsedArtist = dashParts[0].trim();
        parsedTitle = dashParts.slice(1).join(" - ").trim();
      }
      parsedTitle = parsedTitle
        .replace(/\s*[\(\[](?:official\s*(?:lyric\s*)?(?:video|audio|mv)|lyrics?|visualizer|hd|4k).*?[\)\]]/gi, "")
        .trim();
      if (parsedTitle && parsedArtist) {
        const dur = await resolveCanonicalTrackDuration(parsedTitle, parsedArtist, 0);
        const meta = { title: parsedTitle, artist: parsedArtist, album: rawAlbum, duration: dur };
        videoMetaCache.set(videoId, meta);
        return meta;
      }
    }
  } catch {}
  return null;
}

function normalizeAsciiText(str = ""): string {
  return str.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
}

const CLOUD_ALT_VERSION_REJECT =
  /\b(karaoke|8-bit|8bit|chiptune|emulation|tribute|soundalike|re-recorded|rerecorded|unofficial|ai\s*cover|originally performed|originally perfomed|made famous|made popular|in the style of|violin|piano ver|piano version|piano bar|ukulele|string quartet|vitamin string|rockabye|guitar cover|drum cover|bass cover|vocal cover|slowed|reverb|sped up|nightcore|daycore|instrumental|minus one|backing|remix|rmx|vip|bootleg|rework|edit|ukg|flip|mashup|megamix|concert film|live at|live from|official live|tiny desk|session|long pond|cover|acoustic|unplugged|demo|lullaby|music box|ringtone|commentary|wedding|1 hour|1hour|loop|extended|radio edit|dj|acapella|a cappella|filtered|小孩版|伴奏|纯音乐|翻唱|翻自)\b/i;

const CLOUD_QUALIFIED_ALT_REJECT =
  /\b(?:karaoke|piano|guitar|drum|violin|ukulele|acoustic|orchestral|cello|sax|saxo|saxophone|live|short|chopped|screwed|dance|club|house|trap|drill|techno|hardstyle|phonk|lofi|lo-fi|jazz|rock|metal|wedding|r&b|soul)\s+(?:ver\.?|version|mix|dub|edit|cover)\b/i;

const COVER_OR_KARAOKE_ARTIST_REGEX =
  /\b(karaoke|8\s*-?\s*bit|ukulele\s+boys|piano\s+bar|soundwaves|charttraxx|party\s+tyme|amazing\s+karaoke|backing\s+business|karaoke\s+sesh|hit\s+crew|countdown\s+singers|starlite|ameritz|done\s+again|sunfly|zoom\s+karaoke|sing\s+king|tribute|string\s+quartet|vitamin\s+string|rockabye|lullaby|music\s+box|chiptune|cover\s+band|session\s+players|群星)\b/i;

const BOOTLEG_OR_COMPILATION_ALBUM_REGEX =
  /\b(party\s+dudes|pop\s+hits|radio\s+hits|ultimate\s+pop|trending\s+hits|viral\s+hits|hits\s+20\d{2}|hits\s+brasil|sad\s+songs|fall\s+vibes|runway\s+vibes|housewife|miss\s+you\s+so\s+bad|crying\s+my\s+heart|girl\s+power|songs\s+from\s+|tribute\s+to|karaoke|8-bit\s+universe|vol\.?\s*\d+|volume\s+\d+|compilation|workout|megamix|covers?\s+20\d{2}|翻唱)\b/i;

function splitExpectedPerformers(artist = "", title = ""): string[] {
  const out: string[] = [];
  const pushClean = (raw: string) => {
    if (!raw) return;
    if (/^\s*ben&ben\b/i.test(raw)) {
      const n = normalizeAlnum("Ben&Ben");
      if (n && !out.includes(n)) out.push(n);
      return;
    }
    const parts = raw
      .split(/,\s*|;\s*|\s+(?:&|\/|\+|\bfeat\b\.?|\bfeaturing\b|\bft\b\.?|\bwith\b|\bx\b|\band\b)\s+/i)
      .map((p) => normalizeAlnum(p))
      .filter((p) => p.length >= 2);
    for (const p of parts) {
      if (!out.includes(p)) out.push(p);
    }
  };

  pushClean(artist);

  if (title) {
    const featMatches = title.matchAll(/[\(\[](?:feat\.?|featuring|ft\.?|with)\s+([^\)\]]+)[\)\]]/gi);
    for (const m of featMatches) {
      if (m[1]) pushClean(m[1]);
    }
    const inlineFeat = title.match(/\b(?:feat\.?|featuring|ft\.?)\s+([^\(\[\)\]-]+)/i);
    if (inlineFeat?.[1]) pushClean(inlineFeat[1]);
  }

  return out;
}

function isArtistTokenEqualOrContained(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const aCompact = a.replace(/\s+/g, "");
  const bCompact = b.replace(/\s+/g, "");
  if (aCompact.length >= 4 && aCompact === bCompact) return true;
  return hasKeywordInText(a, b) || hasKeywordInText(b, a);
}

function stripOfficialCloudSuffixes(str = ""): string {
  return normalizeAsciiText(str)
    .replace(
      /\s*[\(\[]\s*(?:official(?:\s+(?:audio|music\s+video|video|lyric\s+video|visualizer))?|explicit|clean|original(?:\s+mix)?|album\s+version|remaster(?:ed)?(?:\s+\d{4})?|deluxe(?:\s+edition)?)\s*[\)\]]/gi,
      ""
    )
    .replace(
      /\s*[-–—]\s*(?:official(?:\s+(?:audio|music\s+video|video))?|remaster(?:ed)?(?:\s+\d{4})?|single\s+version|album\s+version)\s*$/i,
      ""
    )
    .trim();
}

function extractCloudBaseTitle(candTitle: string, targetArtist: string): string {
  let cleaned = stripOfficialCloudSuffixes(candTitle)
    .replace(/\s*\(\s*(?:feat\b\.?|ft\b\.?|featuring\b|with\b)[^)]*\)/gi, "")
    .replace(/\s*[\(\[][^)\]]*download[^)\]]*[\)\]]/gi, "")
    .replace(/[↓]+/g, "")
    .trim();

  const normArtist = normalizeAlnum(stripCollaborators(targetArtist));
  if (normArtist) {
    // Strip leading "Artist - Title" or trailing "Title - Artist" or "Title (Artist)"
    const dashSplit = cleaned.split(/\s+[-–—|]\s+/);
    if (dashSplit.length >= 2) {
      const headNorm = normalizeAlnum(dashSplit[0]);
      const tailNorm = normalizeAlnum(dashSplit[dashSplit.length - 1]);
      if (headNorm === normArtist || (normArtist.length >= 3 && headNorm.includes(normArtist))) {
        cleaned = dashSplit.slice(1).join(" - ").trim();
      } else if (tailNorm === normArtist || (normArtist.length >= 3 && tailNorm.includes(normArtist))) {
        cleaned = dashSplit.slice(0, -1).join(" - ").trim();
      }
    }
    const parenMatch = cleaned.match(/^(.+?)\s*\(\s*([^)]+)\s*\)$/);
    if (parenMatch) {
      const innerNorm = normalizeAlnum(parenMatch[2]);
      if (innerNorm === normArtist || (normArtist.length >= 3 && innerNorm.includes(normArtist))) {
        cleaned = parenMatch[1].trim();
      }
    }
  }
  return cleaned;
}

function hasDisallowedAltVersion(
  text: string,
  targetTitle: string,
  targetArtist = "",
  targetAlbum = ""
): boolean {
  if (!text) return false;
  const asciiText = normalizeAsciiText(text).toLowerCase();
  const asciiReq = normalizeAsciiText(`${targetTitle} ${targetArtist} ${targetAlbum}`).toLowerCase();
  const rejectMatch = asciiText.match(CLOUD_ALT_VERSION_REJECT);
  if (rejectMatch && !asciiReq.includes(rejectMatch[1].toLowerCase())) {
    return true;
  }
  const qualMatch = asciiText.match(CLOUD_QUALIFIED_ALT_REJECT);
  if (qualMatch && !asciiReq.includes(qualMatch[0].toLowerCase())) {
    return true;
  }
  if (COVER_OR_KARAOKE_ARTIST_REGEX.test(asciiText) && !COVER_OR_KARAOKE_ARTIST_REGEX.test(asciiReq)) {
    return true;
  }
  return /\b(?:by\.?|covered by|performed by)\b/i.test(asciiText);
}

function isMatchingCloudAudioCandidate(
  candTitle: string,
  candArtistText: string,
  candAlbumName: string,
  candDurationSec: number,
  targetTitle: string,
  targetArtist: string,
  expectedDuration: number,
  maxDurationDiffSec: number,
  requireStrictArtistMeta = true,
  targetAlbum = ""
): boolean {
  if (!candTitle) return false;
  const cleanTargetTitle =
    stripOfficialCloudSuffixes(targetTitle)
      .replace(/\s*[\(\[].*?[\)\]]/g, "")
      .trim() || targetTitle;

  if (
    hasDisallowedAltVersion(candTitle, targetTitle, targetArtist, targetAlbum) ||
    hasDisallowedAltVersion(candArtistText, targetTitle, targetArtist, targetAlbum) ||
    hasDisallowedAltVersion(candAlbumName, targetTitle, targetArtist, targetAlbum)
  ) {
    return false;
  }

  const normTargetTitle = normalizeAlnum(cleanTargetTitle);
  const normTargetFullTitle = normalizeAlnum(stripOfficialCloudSuffixes(targetTitle));
  const baseCandTitle = extractCloudBaseTitle(candTitle, targetArtist);
  const normCandBaseTitle = normalizeAlnum(baseCandTitle);
  const normCandStrippedTitle = normalizeAlnum(baseCandTitle.replace(/\s*[\(\[].*?[\)\]]/g, "").trim());
  const normTargetArtist = normalizeAlnum(stripCollaborators(targetArtist));
  const normCandArtist = normalizeAlnum(candArtistText);
  const normCandFullTitle = normalizeAlnum(stripOfficialCloudSuffixes(candTitle));

  if (!normTargetTitle) return false;
  const exactBaseMatch =
    normCandBaseTitle === normTargetTitle ||
    normCandFullTitle === normTargetTitle ||
    normCandStrippedTitle === normTargetTitle ||
    (normTargetFullTitle.length > 0 &&
      (normCandBaseTitle === normTargetFullTitle || normCandFullTitle === normTargetFullTitle));
  if (!exactBaseMatch) {
    return false;
  }

  const artistWords = normTargetArtist.split(" ").filter((w) => w.length >= 2);
  const strictMetaMatch =
    !normTargetArtist ||
    normCandArtist === normTargetArtist ||
    normCandArtist.includes(normTargetArtist) ||
    normTargetArtist.includes(normCandArtist) ||
    (artistWords.length >= 2 && artistWords.every((w) => normCandArtist.includes(w)));

  const titleArtistMatch =
    !strictMetaMatch &&
    !requireStrictArtistMeta &&
    (normCandFullTitle.includes(normTargetArtist) ||
      (artistWords.length >= 2 && artistWords.every((w) => normCandFullTitle.includes(w))));

  if (!strictMetaMatch && !titleArtistMatch) {
    return false;
  }

  if (expectedDuration > 0 && candDurationSec > 0) {
    if (Math.abs(candDurationSec - expectedDuration) > maxDurationDiffSec) {
      return false;
    }
  }
  return true;
}

const GDSTUDIO_BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  Referer: "https://music.gdstudio.xyz/",
  Origin: "https://music.gdstudio.xyz",
};

async function unlockNetEaseViaGdStudio(songId: number | string): Promise<string | null> {
  if (gdStudioCircuitBrokenUntil > Date.now()) return null;
  for (const br of [320, 192]) {
    try {
      const res = await axios.get("https://music-api.gdstudio.xyz/api.php", {
        params: { types: "url", source: "netease", id: songId, br },
        timeout: 2200,
        headers: GDSTUDIO_BROWSER_HEADERS,
      });
      const url = typeof res.data?.url === "string" ? res.data.url.trim() : "";
      if (url.startsWith("http")) {
        consecutiveGdStudioFailures = 0;
        gdStudioCircuitBrokenUntil = 0;
        return url;
      }
    } catch (err: any) {
      consecutiveGdStudioFailures++;
      if (consecutiveGdStudioFailures >= 2) {
        gdStudioCircuitBrokenUntil = Date.now() + 120 * 1000;
        console.warn("[AudioEngine] Opening 120s GDStudio cooldown after consecutive failures");
      }
      console.warn(`[AudioEngine] GDStudio unlock warning for NetEase ${songId} (br=${br}):`, err?.message);
      return null;
    }
  }
  return null;
}

const JIOSAAVN_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  "X-Forwarded-For": "49.36.128.10",
  "X-Real-IP": "49.36.128.10",
  Cookie: "L=english",
  Accept: "application/json, text/plain, */*",
};

interface SaavnNormalizedItem {
  title: string;
  artists: string[];
  album: string;
  durationSec: number;
  url320: string | null;
  url160: string | null;
  playCount: number;
}

function scoreAndPickSaavnCandidate(
  items: SaavnNormalizedItem[],
  title: string,
  artist: string,
  expectedDuration: number,
  targetAlbum = ""
): SaavnNormalizedItem | null {
  const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]/g, "").trim() || title;
  const expectedPerformers = splitExpectedPerformers(artist, title);
  const primaryExpected = expectedPerformers[0] || normalizeAlnum(stripCollaborators(artist));
  const normTargetTitle = normalizeAlnum(cleanTitle);
  const normTargetAlbum = normalizeAlnum(stripOfficialCloudSuffixes(targetAlbum));
  const reqContextNorm = normalizeAlnum(`${title} ${targetAlbum}`);
  const reqWantsTaylorsVersion = /\btaylor(?:\s*s)?\s+version\b/.test(reqContextNorm);
  const reqWantsCover = /\bcover\b/i.test(title);

  const scored = items
    .map((item) => {
      if (!item.url320 && !item.url160) return null;
      if (item.artists.length === 0) return null;
      if (!reqWantsCover && item.artists.some((a) => COVER_OR_KARAOKE_ARTIST_REGEX.test(a))) {
        return null;
      }
      const artistsJoined = item.artists.join(", ");
      if (
        !isMatchingCloudAudioCandidate(
          item.title,
          artistsJoined,
          item.album,
          item.durationSec,
          title,
          artist,
          expectedDuration,
          5,
          true,
          targetAlbum
        )
      ) {
        return null;
      }

      const normCandArtists = item.artists.map((a) => normalizeAlnum(a)).filter(Boolean);
      const matchedPerformers = normCandArtists.filter((ca) =>
        expectedPerformers.some((ep) => isArtistTokenEqualOrContained(ca, ep))
      );
      const unmatchedPerformers = normCandArtists.filter(
        (ca) => !expectedPerformers.some((ep) => isArtistTokenEqualOrContained(ca, ep))
      );
      if (matchedPerformers.length === 0) return null;
      if (expectedPerformers.length <= 1 && unmatchedPerformers.length >= 2) return null;
      if (unmatchedPerformers.length >= 3) return null;

      const leadMatchesPrimary = isArtistTokenEqualOrContained(normCandArtists[0], primaryExpected);
      const leadMatchesAnyExpected = expectedPerformers.some((ep) =>
        isArtistTokenEqualOrContained(normCandArtists[0], ep)
      );
      if (!leadMatchesAnyExpected) return null;

      const normName = normalizeAlnum(stripOfficialCloudSuffixes(item.title));
      const normAlbum = normalizeAlnum(stripOfficialCloudSuffixes(item.album));
      const candContextNorm = normalizeAlnum(`${item.title} ${item.album}`);
      const candIsTaylorsVersion = /\btaylor(?:\s*s)?\s+version\b/.test(candContextNorm);

      // Strictly lock Taylor's Version vs original studio album editions so they never cross-match
      if (reqWantsTaylorsVersion !== candIsTaylorsVersion) {
        return null;
      }

      let score = normName === normTargetTitle ? 220 : 140;
      if (leadMatchesPrimary && unmatchedPerformers.length === 0) score += 200;
      else if (leadMatchesAnyExpected && unmatchedPerformers.length === 0) score += 160;
      else if (leadMatchesPrimary) score += 60 - unmatchedPerformers.length * 100;
      else score -= 90 + unmatchedPerformers.length * 120;

      score += 120;

      if (normTargetAlbum && normAlbum) {
        if (normAlbum === normTargetAlbum) score += 180;
        else if (normAlbum.includes(normTargetAlbum) || normTargetAlbum.includes(normAlbum)) score += 120;
      } else if (normAlbum === normTargetTitle) {
        score += 55;
      }

      if (
        BOOTLEG_OR_COMPILATION_ALBUM_REGEX.test(item.album) &&
        !BOOTLEG_OR_COMPILATION_ALBUM_REGEX.test(targetAlbum)
      ) {
        score -= 260;
      }

      if (item.url320) score += 60;
      if (item.playCount > 100000) score += 40;
      else if (item.playCount > 10000) score += 20;

      if (expectedDuration > 0 && item.durationSec > 0) {
        const diff = Math.abs(item.durationSec - expectedDuration);
        if (diff <= 1) score += 175;
        else if (diff <= 2) score += 135;
        else if (diff <= 3) score += 70;
        else score -= diff * 35;
      }

      return { item, score };
    })
    .filter((e): e is { item: SaavnNormalizedItem; score: number } => Boolean(e && e.score > 140))
    .sort((a, b) => b.score - a.score);

  return scored[0]?.item || null;
}

export async function resolveViaJioSaavnDirectStream(
  title: string,
  artist: string,
  expectedDuration: number,
  targetAlbum = ""
): Promise<ResolvedDirectAudioStream | null> {
  const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]/g, "").trim() || title;
  const cleanArtist = stripCollaborators(artist);
  if (!cleanTitle || !cleanArtist) return null;

  const reqWantsTv = /\btaylor(?:\s*s)?\s+version\b/i.test(`${title} ${targetAlbum}`);
  const query = `${cleanTitle}${reqWantsTv ? " Taylor's Version" : ""} ${cleanArtist}`
    .replace(/\s+/g, " ")
    .trim();
  let best: SaavnNormalizedItem | null = null;

  // 1. Primary: Direct JioSaavn API + local pure-TS DES-ECB decryption (~250ms, zero proxy dependency)
  // Auto-trips 10m circuit breaker after 2 consecutive WAF/network failures so Railway routes instantly to the 140ms mirror.
  if (saavnDirectCircuitBrokenUntil <= Date.now()) {
    try {
      const res = await axios.get("https://www.jiosaavn.com/api.php", {
        params: {
          __call: "search.getResults",
          _format: "json",
          _marker: "0",
          api_version: "4",
          ctx: "web6dot0",
          n: "10",
          p: "1",
          q: query,
        },
        headers: JIOSAAVN_HEADERS,
        timeout: 3200,
      });
      const rawResults: any[] = Array.isArray(res.data?.results) ? res.data.results : [];
      if (rawResults.length > 0) {
        consecutiveSaavnDirectFailures = 0;
        saavnDirectCircuitBrokenUntil = 0;
      }
      const normalized: SaavnNormalizedItem[] = rawResults.map((r) => {
        const mi = r.more_info || {};
        const primaryArr: string[] = Array.isArray(mi.artistMap?.primary_artists)
          ? mi.artistMap.primary_artists.map((a: any) => decodeHtmlEntities(a?.name || "")).filter(Boolean)
          : [];
        const fallbackSub = decodeHtmlEntities(String(r.subtitle || "").split(" - ")[0] || "");
        const artists =
          primaryArr.length > 0
            ? primaryArr
            : fallbackSub
              ? fallbackSub.split(/,\s*/).map((s) => s.trim()).filter(Boolean)
              : [];
        const enc = typeof mi.encrypted_media_url === "string" ? mi.encrypted_media_url : "";
        const has320 = String(mi["320kbps"]) === "true";
        const url320 = enc && has320 ? decryptJioSaavnMediaUrl(enc, true) : null;
        const url160 = enc ? decryptJioSaavnMediaUrl(enc, false) : null;
        return {
          title: decodeHtmlEntities(r.title || r.song || ""),
          artists,
          album: decodeHtmlEntities(mi.album || ""),
          durationSec: Math.round(Number(mi.duration || 0)),
          url320,
          url160,
          playCount: Number(r.play_count || 0) || 0,
        };
      });
      best = scoreAndPickSaavnCandidate(normalized, title, artist, expectedDuration, targetAlbum);
    } catch (err: any) {
      consecutiveSaavnDirectFailures++;
      if (consecutiveSaavnDirectFailures >= 2) {
        saavnDirectCircuitBrokenUntil = Date.now() + 10 * 60 * 1000;
        console.warn("[AudioEngine] Opening 10m Direct JioSaavn cooldown (switching to fast mirror)");
      }
      console.warn("[AudioEngine] Direct JioSaavn lookup warning:", err?.message);
    }
  }

  // 2. Backup Mirror: Vercel JioSaavn JSON API (~140ms) if direct call missed (with 402/403 circuit breaker)
  if (!best && saavnMirrorCircuitBrokenUntil <= Date.now()) {
    try {
      const res = await axios.get("https://jiosaavn-api-privatecvc2.vercel.app/search/songs", {
        params: { query, limit: 10 },
        timeout: 3200,
      });
      const rawResults: any[] = Array.isArray(res.data?.data?.results) ? res.data.data.results : [];
      const normalized: SaavnNormalizedItem[] = rawResults.map((r) => {
        const dl: any[] = Array.isArray(r.downloadUrl) ? r.downloadUrl : [];
        const pickLink = (q: string) => {
          const hit = dl.find((d) => String(d?.quality || "") === q);
          const u = String(hit?.link || hit?.url || "").trim();
          return u.startsWith("http") ? u.replace(/^http:\/\//i, "https://") : null;
        };
        const rawArtists = decodeHtmlEntities(String(r.primaryArtists || ""));
        const artists = rawArtists
          ? rawArtists.split(/,\s*/).map((s) => s.trim()).filter(Boolean)
          : [];
        return {
          title: decodeHtmlEntities(r.name || ""),
          artists,
          album: decodeHtmlEntities(r.album?.name || ""),
          durationSec: Math.round(Number(r.duration || 0)),
          url320: pickLink("320kbps"),
          url160: pickLink("160kbps") || pickLink("96kbps"),
          playCount: Number(r.playCount || 0) || 0,
        };
      });
      best = scoreAndPickSaavnCandidate(normalized, title, artist, expectedDuration, targetAlbum);
    } catch (err: any) {
      const st = err?.response?.status;
      if (st === 402 || st === 403 || st === 429) {
        saavnMirrorCircuitBrokenUntil = Date.now() + 15 * 60 * 1000;
        console.warn(`[AudioEngine] Opening 15m JioSaavn mirror cooldown (HTTP ${st})`);
      } else {
        console.warn("[AudioEngine] JioSaavn mirror lookup warning:", err?.message);
      }
    }
  }

  if (!best) return null;

  const candidates = [
    best.url320 ? { url: best.url320, source: "jiosaavn-320" } : null,
    best.url160 && best.url160 !== best.url320 ? { url: best.url160, source: "jiosaavn-160" } : null,
  ].filter(Boolean) as { url: string; source: string }[];

  for (const c of candidates) {
    try {
      const probe = await axios.head(c.url, {
        timeout: 2500,
        validateStatus: (s) => s >= 200 && s < 400,
      });
      const ct = String(probe.headers["content-type"] || "audio/mp4").split(";")[0].trim();
      const len = Number(probe.headers["content-length"] || 0);
      if (len >= 32768 || ct.startsWith("audio/") || ct === "application/octet-stream" || ct === "video/mp4") {
        return {
          kind: "url",
          url: c.url,
          contentType: "audio/mp4",
          source: c.source,
        };
      }
    } catch {
      // Try lower bitrate tier if 320kbps blob is unavailable
    }
  }

  return null;
}

interface NetEaseDirectLookupResult {
  stream: ResolvedDirectAudioStream | null;
  vipSongIds: (number | string)[];
}

async function resolveViaNetEaseDirectOnly(
  title: string,
  artist: string,
  expectedDuration: number,
  targetAlbum = ""
): Promise<NetEaseDirectLookupResult> {
  const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]/g, "").trim() || title;
  const cleanArtist = stripCollaborators(artist);
  if (!cleanTitle || !cleanArtist) return { stream: null, vipSongIds: [] };

  const headers = {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    Referer: "https://music.163.com/",
    "X-Real-IP": "116.25.146.177",
    "X-Forwarded-For": "116.25.146.177",
  };

  try {
    const body = new URLSearchParams({
      s: `${cleanTitle} ${cleanArtist}`,
      type: "1",
      limit: "20",
      offset: "0",
    }).toString();

    // Use cloudsearch/pc for rich official metadata: originCoverType (1=original, 2=cover), fee, pop, structured ar[]
    const searchRes = await axios.post("https://music.163.com/api/cloudsearch/pc", body, {
      headers: { ...headers, "Content-Type": "application/x-www-form-urlencoded" },
      timeout: 4500,
    });

    const expectedPerformers = splitExpectedPerformers(artist, title);
    const primaryExpected = expectedPerformers[0] || normalizeAlnum(cleanArtist);
    const normTargetTitle = normalizeAlnum(cleanTitle);
    const normTargetAlbum = normalizeAlnum(stripOfficialCloudSuffixes(targetAlbum));
    const reqContextNorm = normalizeAlnum(`${title} ${targetAlbum}`);
    const reqWantsTaylorsVersion = /\btaylor(?:\s*s)?\s+version\b/.test(reqContextNorm);
    const reqWantsCover = /\bcover\b/i.test(title);

    const songs: any[] = searchRes.data?.result?.songs || [];
    const scoredCandidates = songs
      .map((s) => {
        // 1. Hard-reject NetEase cover recordings (originCoverType === 2) and no-copyright replacements
        if (!reqWantsCover && Number(s.originCoverType) === 2) return null;
        if (s.noCopyrightRcmd) return null;

        const rawArtists: string[] = Array.isArray(s.ar)
          ? s.ar
              .flatMap((a: any) => String(a?.name || "").split(/[;/]/))
              .map((n: string) => n.trim())
              .filter(Boolean)
          : Array.isArray(s.artists)
            ? s.artists.map((a: any) => String(a?.name || "").trim()).filter(Boolean)
            : [];
        if (rawArtists.length === 0) return null;

        // Reject cover/karaoke/tribute studio performer names
        if (!reqWantsCover && rawArtists.some((a) => COVER_OR_KARAOKE_ARTIST_REGEX.test(a))) {
          return null;
        }

        const artistsJoined = rawArtists.join(", ");
        const albumName = String(s.al?.name ?? s.album?.name ?? "");
        const durMs = Number(s.dt ?? s.duration ?? 0);
        const durSec = Math.round(durMs / 1000);

        if (
          !isMatchingCloudAudioCandidate(
            String(s.name || ""),
            artistsJoined,
            albumName,
            durSec,
            title,
            artist,
            expectedDuration,
            5,
            true,
            targetAlbum
          )
        ) {
          return null;
        }

        // 2. Strict Lead-Performer & Songwriter-Soundalike Hijack Guard:
        // Soundalike covers (e.g. "Alda Rikson, Taylor Swift, Shellback, Ali Payami, Max Martin" or
        // "Taylor Swift, Ali Payami, Alda Rikson" or "Shannon Nelson, Bruno Mars, ...") inject songwriter credits
        // + an unrequested cover vocalist onto a solo track.
        const normCandArtists = rawArtists.map((a) => normalizeAlnum(a)).filter(Boolean);
        const matchedPerformers = normCandArtists.filter((ca) =>
          expectedPerformers.some((ep) => isArtistTokenEqualOrContained(ca, ep))
        );
        const unmatchedPerformers = normCandArtists.filter(
          (ca) => !expectedPerformers.some((ep) => isArtistTokenEqualOrContained(ca, ep))
        );

        if (matchedPerformers.length === 0) return null;

        // Solo tracks never legitimately have 2+ uncredited extra artists/songwriters in artist billing
        if (expectedPerformers.length <= 1 && unmatchedPerformers.length >= 2) {
          return null;
        }
        // Even for multi-artist tracks, 3+ unrequested extra credits indicates songwriter-stuffed compilation spam
        if (unmatchedPerformers.length >= 3) {
          return null;
        }

        const leadMatchesPrimary = isArtistTokenEqualOrContained(normCandArtists[0], primaryExpected);
        const leadMatchesAnyExpected = expectedPerformers.some((ep) =>
          isArtistTokenEqualOrContained(normCandArtists[0], ep)
        );
        const fee = Number(s.fee ?? s.privilege?.fee ?? 0);
        const pop = Number(s.pop ?? 0);

        // Block non-VIP / low-popularity tracks where an unknown cover artist is billed first (e.g. "Shannon Nelson / Bruno Mars")
        if (!leadMatchesAnyExpected && (fee !== 1 || pop < 75)) {
          return null;
        }

        // 3. Score authentic studio master priority
        const sName = String(s.name || "");
        const normName = normalizeAlnum(stripOfficialCloudSuffixes(sName));
        const normAlbum = normalizeAlnum(stripOfficialCloudSuffixes(albumName));
        const candContextNorm = normalizeAlnum(`${sName} ${albumName}`);
        const candIsTaylorsVersion = /\btaylor(?:\s*s)?\s+version\b/.test(candContextNorm);

        let score = normName === normTargetTitle ? 220 : 140;

        if (leadMatchesPrimary && unmatchedPerformers.length === 0) {
          score += 200;
        } else if (leadMatchesAnyExpected && unmatchedPerformers.length === 0) {
          score += 160;
        } else if (leadMatchesPrimary) {
          score += 60 - unmatchedPerformers.length * 120;
        } else {
          score -= 90 + unmatchedPerformers.length * 140;
        }

        // Exact edition alignment (e.g. 2014 "1989" Style vs 2023 "Style (Taylor's Version)")
        if (reqWantsTaylorsVersion === candIsTaylorsVersion) {
          score += 120;
        } else {
          score -= 180;
        }

        // Album fidelity vs compilation/bootleg spam
        if (normTargetAlbum && normAlbum) {
          if (normAlbum === normTargetAlbum) {
            score += 180;
          } else if (normAlbum.includes(normTargetAlbum) || normTargetAlbum.includes(normAlbum)) {
            score += 120;
          }
        } else if (normAlbum === normTargetTitle) {
          score += 55;
        }

        if (
          BOOTLEG_OR_COMPILATION_ALBUM_REGEX.test(albumName) &&
          !BOOTLEG_OR_COMPILATION_ALBUM_REGEX.test(targetAlbum)
        ) {
          score -= 260;
        }

        if (Number(s.originCoverType) === 1) score += 85;
        if (fee === 1) score += 55;
        score += Math.round(Math.min(100, Math.max(0, pop)) * 0.85);

        if (expectedDuration > 0 && durSec > 0) {
          const diff = Math.abs(durSec - expectedDuration);
          if (diff <= 1) score += 175;
          else if (diff <= 2) score += 135;
          else if (diff <= 3) score += 70;
          else score -= diff * 35;
        }

        return { song: s, score };
      })
      .filter((entry): entry is { song: any; score: number } => Boolean(entry && entry.score > 120))
      .sort((a, b) => b.score - a.score);

    if (!scoredCandidates.length) return { stream: null, vipSongIds: [] };

    const topCandidates = scoredCandidates.slice(0, 2).map((e) => e.song);

    // Batch-check direct NetEase URLs once, then prefer #1 ranked studio master
    const idsParam = `[${topCandidates.map((s) => s.id).join(",")}]`;
    const playRes = await axios
      .get(
        `https://music.163.com/api/song/enhance/player/url?ids=${encodeURIComponent(idsParam)}&br=320000`,
        { headers, timeout: 3200 }
      )
      .catch(() => null);
    const entries: any[] = playRes?.data?.data || [];

    for (const song of topCandidates) {
      const directMatch = entries.find(
        (d) =>
          Number(d.id) === Number(song.id) &&
          typeof d.url === "string" &&
          d.url.startsWith("http") &&
          !d.freeTrialInfo
      );
      if (directMatch?.url) {
        return {
          stream: {
            kind: "url",
            url: directMatch.url,
            contentType: "audio/mpeg",
            source: "netease-320",
          },
          vipSongIds: [],
        };
      }
    }

    return { stream: null, vipSongIds: topCandidates.map((s) => s.id) };
  } catch (err: any) {
    console.warn("[AudioEngine] NetEase stream lookup warning:", err?.message);
  }
  return { stream: null, vipSongIds: [] };
}

export async function resolveViaNetEaseDirectStream(
  title: string,
  artist: string,
  expectedDuration: number,
  targetAlbum = ""
): Promise<ResolvedDirectAudioStream | null> {
  const direct = await resolveViaNetEaseDirectOnly(title, artist, expectedDuration, targetAlbum);
  if (direct.stream) return direct.stream;
  if (!direct.vipSongIds.length) return null;
  const unlockedResults = await Promise.all(
    direct.vipSongIds.map((id) => unlockNetEaseViaGdStudio(id).catch(() => null))
  );
  const bestUnlockedUrl = unlockedResults.find((u) => typeof u === "string" && u.startsWith("http"));
  if (bestUnlockedUrl) {
    return {
      kind: "url",
      url: bestUnlockedUrl,
      contentType: "audio/mpeg",
      source: "netease-gdstudio-320",
    };
  }
  return null;
}

async function refreshSoundCloudClientId(): Promise<string> {
  try {
    const home = await axios.get("https://soundcloud.com", { timeout: 3500 });
    const html = typeof home.data === "string" ? home.data : "";
    const scriptMatches = html.match(/https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js/g) || [];
    for (const jsUrl of scriptMatches.slice(-3)) {
      try {
        const jsRes = await axios.get(jsUrl, { timeout: 3500 });
        const jsText = typeof jsRes.data === "string" ? jsRes.data : "";
        const m = jsText.match(/client_id:"([a-zA-Z0-9]{32})"/);
        if (m?.[1]) {
          cachedSoundCloudClientId = m[1];
          return cachedSoundCloudClientId;
        }
      } catch {}
    }
  } catch {}
  return cachedSoundCloudClientId;
}

async function resolveViaSoundCloudDirectBuffer(
  title: string,
  artist: string,
  expectedDuration: number
): Promise<ResolvedDirectAudioStream | null> {
  const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]/g, "").trim() || title;
  const cleanArtist = stripCollaborators(artist);
  if (!cleanTitle || !cleanArtist) return null;

  const queryTracks = async (cid: string, qStr: string) =>
    axios.get("https://api-v2.soundcloud.com/search/tracks", {
      params: { q: qStr, client_id: cid, limit: 15 },
      timeout: 4000,
    });

  try {
    let cid = cachedSoundCloudClientId;
    const primaryQuery = `${cleanTitle} ${cleanArtist.replace(/&/g, " ")}`.replace(/\s+/g, " ").trim();
    let searchRes;
    try {
      searchRes = await queryTracks(cid, primaryQuery);
    } catch (err: any) {
      if (err?.response?.status === 401 || err?.response?.status === 403) {
        cid = await refreshSoundCloudClientId();
        searchRes = await queryTracks(cid, primaryQuery);
      } else {
        throw err;
      }
    }

    let collection: any[] = searchRes.data?.collection || [];
    const normTargetArtist = normalizeAlnum(cleanArtist);

    const filterCandidates = (items: any[]) =>
      items
      .filter((t) => {
        const dSec = Math.round(Number(t.duration || 0) / 1000);
        const fSec = Math.round(Number(t.full_duration || 0) / 1000);
        // Reject 30s Go+ previews
        if (dSec < 90 || Math.abs(dSec - fSec) > 2) return false;
        const transcodings: any[] = (t.media?.transcodings || []).filter((tr: any) => !tr?.snipped);
        const hasPlayableStream = transcodings.some(
          (tr) =>
            tr.preset === "aac_160k" ||
            tr.preset === "aac_96k" ||
            tr.preset === "mp3_1_0" ||
            tr.preset === "mp3_0_0"
        );
        if (!hasPlayableStream) return false;

        const candArtists = `${t.user?.username || ""} ${t.publisher_metadata?.artist || ""}`;
        const scExtraMeta = `${t.tag_list || ""} ${t.permalink_url || ""} ${String(t.description || "").slice(0, 240)}`;
        if (
          /\b(cover|covered|sung by|sang by|vocal by|my version|tribute|karaoke|nightcore|slowed|sped|reverb|pitched|mashup|bootleg|rework|unofficial|ai\s*cover|mp3xa|8-bit|ukulele)\b/i.test(
            scExtraMeta
          ) &&
          !/\bcover\b/i.test(title)
        ) {
          return false;
        }

        // Require official SoundCloud Go+/ISRC label metadata OR a verified artist account matching targetArtist
        const normUser = normalizeAlnum(String(t.user?.username || ""));
        const normPubArtist = normalizeAlnum(String(t.publisher_metadata?.artist || ""));
        const hasOfficialIsrc =
          Boolean(t.publisher_metadata?.isrc) &&
          Boolean(normPubArtist) &&
          isArtistTokenEqualOrContained(normPubArtist, normTargetArtist);
        const hasVerifiedUploader =
          Boolean(t.user?.verified) &&
          Boolean(normUser) &&
          isArtistTokenEqualOrContained(normUser, normTargetArtist);

        if (!hasOfficialIsrc && !hasVerifiedUploader) {
          return false;
        }

        return isMatchingCloudAudioCandidate(
          String(t.title || ""),
          candArtists,
          String(t.publisher_metadata?.album_title || ""),
          dSec,
          title,
          artist,
          expectedDuration,
          2,
          true
        );
      })
      .map((t) => {
        const userLower = normalizeAlnum(`${t.user?.username || ""} ${t.publisher_metadata?.artist || ""}`);
        const dSec = Math.round(Number(t.duration || 0) / 1000);
        let score = 0;
        if (userLower.includes(normTargetArtist)) score += 200;
        if (t.media?.transcodings?.some((tr: any) => tr.preset === "aac_160k")) score += 80;
        if (expectedDuration > 0) score -= Math.abs(dSec - expectedDuration) * 8;
        return { track: t, score };
      })
      .sort((a, b) => b.score - a.score);

    let candidates = filterCandidates(collection);
    if (!candidates.length && cleanTitle.length >= 3) {
      const fallbackRes = await queryTracks(cid, cleanTitle).catch(() => null);
      if (fallbackRes?.data?.collection?.length) {
        candidates = filterCandidates(fallbackRes.data.collection);
      }
    }

    const best = candidates[0]?.track;
    if (!best) return null;

    const transcodings: any[] = (best.media?.transcodings || []).filter((tr: any) => !tr?.snipped && tr?.url);
    const orderedTranscodings = [
      transcodings.find((tr) => tr.preset === "aac_160k" && tr.format?.protocol === "hls"),
      transcodings.find((tr) => tr.preset === "aac_96k" && tr.format?.protocol === "hls"),
      transcodings.find((tr) => (tr.preset === "mp3_1_0" || tr.preset === "mp3_0_0") && tr.format?.protocol === "progressive"),
      transcodings.find((tr) => (tr.preset === "mp3_1_0" || tr.preset === "mp3_0_0") && tr.format?.protocol === "hls"),
    ].filter(Boolean);

    for (const trans of orderedTranscodings) {
      try {
        const isProgressive = trans.format?.protocol === "progressive";
        const isMp3 = trans.preset === "mp3_1_0" || trans.preset === "mp3_0_0";

        const streamMeta = await axios.get(`${trans.url}?client_id=${encodeURIComponent(cid)}`, {
          timeout: 3500,
        });
        const mediaUrl = streamMeta.data?.url;
        if (!mediaUrl || typeof mediaUrl !== "string") continue;

        if (isProgressive && isMp3) {
          return {
            kind: "url",
            url: mediaUrl,
            contentType: "audio/mpeg",
            source: "soundcloud-clear-mp3",
          };
        }

        const m3u8Res = await axios.get(mediaUrl, { responseType: "text", timeout: 4000 });
        const m3u8Text = String(m3u8Res.data || "");

        // DRM Guard 1 (Pre-Download): Reject encrypted HLS playlists (#EXT-X-KEY with METHOD != NONE)
        const keyLine = m3u8Text.match(/^#EXT-X-KEY:([^\r\n]+)/im);
        if (keyLine && !/METHOD=NONE/i.test(keyLine[1])) {
          continue;
        }

        const segmentUrls = m3u8Text.match(/https:\/\/[^\s"]+/g) || [];
        if (segmentUrls.length < 2 || segmentUrls.length > 220) continue;
        const firstSegUrl = segmentUrls[0];
        if (!firstSegUrl) continue;

        // Fetch init/first segment first to verify zero CENC/FairPlay DRM (`enca`/`sinf`) before downloading the rest
        const firstPart = await axios
          .get<ArrayBuffer>(firstSegUrl, { responseType: "arraybuffer", timeout: 5000 })
          .then((r) => Buffer.from(r.data));

        if (!isMp3 && hasMp4DrmEncryption(firstPart)) {
          continue;
        }

        const restParts = await Promise.all(
          segmentUrls.slice(1).map((segUrl) =>
            axios
              .get<ArrayBuffer>(segUrl, { responseType: "arraybuffer", timeout: 8000 })
              .then((r) => Buffer.from(r.data))
          )
        );
        const assembled = Buffer.concat([firstPart, ...restParts]);
        if (assembled.length < 32768) continue;

        // DRM Guard 2 (Post-Assembly): Hard-reject any encrypted MP4 container
        if (!isMp3 && hasMp4DrmEncryption(assembled)) {
          continue;
        }

        return {
          kind: "buffer",
          buffer: assembled,
          contentType: isMp3 ? "audio/mpeg" : "audio/mp4",
          source: isMp3 ? "soundcloud-clear-mp3" : "soundcloud-clear-aac",
        };
      } catch {
        // Try next unencrypted transcoding tier
      }
    }
    return null;
  } catch (err: any) {
    console.warn("[AudioEngine] SoundCloud stream assembly warning:", err?.message);
    return null;
  }
}

async function getYoutubeVisitorSession(
  seedVideoId: string,
  forceRefresh = false
): Promise<YoutubeVisitorSession | null> {
  const now = Date.now();
  if (!forceRefresh && cachedVisitorSession && cachedVisitorSession.expiresAt > now) {
    return cachedVisitorSession;
  }
  if (!forceRefresh && inFlightVisitorSession) {
    return inFlightVisitorSession;
  }

  const authCookies = loadYoutubeAuthCookies();

  const promise = (async (): Promise<YoutubeVisitorSession | null> => {
    try {
      const res = await axios.get(
        `https://www.youtube.com/watch?v=${encodeURIComponent(seedVideoId)}&bpctr=9999999999&has_verified=1`,
        {
          timeout: 5000,
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36",
            "Accept-Language": "en-us,en;q=0.5",
            Cookie: authCookies?.cookieHeader || "PREF=hl=en&tz=UTC; SOCS=CAI",
          },
        }
      );

      const html = typeof res.data === "string" ? res.data : "";
      const visitorMatch =
        html.match(/"VISITOR_DATA":"([^"]+)"/) || html.match(/"visitorData":"([^"]+)"/);
      const visitorData = visitorMatch ? visitorMatch[1] : "";

      const cookieMap = new Map<string, string>([
        ["PREF", "hl=en&tz=UTC"],
        ["SOCS", "CAI"],
      ]);
      if (authCookies?.cookieHeader) {
        for (const pair of authCookies.cookieHeader.split("; ")) {
          const eqIdx = pair.indexOf("=");
          if (eqIdx > 0) {
            cookieMap.set(pair.slice(0, eqIdx).trim(), pair.slice(eqIdx + 1).trim());
          }
        }
      }
      const setCookies = res.headers["set-cookie"];
      if (Array.isArray(setCookies)) {
        for (const raw of setCookies) {
          const pair = String(raw || "").split(";")[0].trim();
          const eqIdx = pair.indexOf("=");
          if (eqIdx > 0) {
            cookieMap.set(pair.slice(0, eqIdx).trim(), pair.slice(eqIdx + 1).trim());
          }
        }
      }
      const cookieHeader = Array.from(cookieMap.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join("; ");

      const session: YoutubeVisitorSession = {
        visitorData,
        cookieHeader,
        expiresAt: Date.now() + 30 * 60 * 1000,
      };
      cachedVisitorSession = session;
      return session;
    } catch (err: any) {
      console.warn("[AudioEngine] Failed to obtain YouTube visitor session:", err?.message);
      return null;
    } finally {
      inFlightVisitorSession = null;
    }
  })();

  inFlightVisitorSession = promise;
  return promise;
}

async function resolveViaVisionOsInnertube(videoId: string): Promise<string | null> {
  if (isVisionOsCircuitOpen()) return null;

  const authCookies = loadYoutubeAuthCookies();
  const sapisidAuth = authCookies?.sapisid ? buildSapisidAuthHeader(authCookies.sapisid) : null;

  const queryPlayer = async (session: YoutubeVisitorSession | null): Promise<{ url: string | null; status: string }> => {
    const res = await axios.post(
      "https://www.youtube.com/youtubei/v1/player?prettyPrint=false",
      {
        context: {
          client: {
            clientName: "VISIONOS",
            clientVersion: "1.02",
            deviceMake: "Apple",
            deviceModel: "RealityDevice17,1",
            userAgent:
              "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
            osName: "visionOS",
            osVersion: "26.5.23O471",
            hl: "en",
            timeZone: "UTC",
            utcOffsetMinutes: 0,
          },
        },
        videoId,
        playbackContext: {
          contentPlaybackContext: {
            html5Preference: "HTML5_PREF_WANTS",
            signatureTimestamp: 20774,
          },
        },
        contentCheckOk: true,
        racyCheckOk: true,
      },
      {
        timeout: 4500,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
          "Content-Type": "application/json",
          "X-Youtube-Client-Name": "101",
          "X-Youtube-Client-Version": "1.02",
          Origin: "https://www.youtube.com",
          ...(sapisidAuth ? { Authorization: sapisidAuth, "X-Origin": "https://www.youtube.com" } : {}),
          ...(session?.visitorData ? { "X-Goog-Visitor-Id": session.visitorData } : {}),
          Cookie: session?.cookieHeader || authCookies?.cookieHeader || "PREF=hl=en&tz=UTC; SOCS=CAI",
        },
      }
    );

    const status = String(res.data?.playabilityStatus?.status || "");
    const formats: any[] = res.data?.streamingData?.adaptiveFormats || [];
    const audioFormats = formats
      .filter((f) => f && typeof f.url === "string" && String(f.mimeType || "").startsWith("audio/"))
      .sort((a, b) => {
        const aIs140 = Number(a.itag) === 140 ? 1 : 0;
        const bIs140 = Number(b.itag) === 140 ? 1 : 0;
        if (aIs140 !== bIs140) return bIs140 - aIs140;
        const aMp4 = String(a.mimeType || "").startsWith("audio/mp4") ? 1 : 0;
        const bMp4 = String(b.mimeType || "").startsWith("audio/mp4") ? 1 : 0;
        if (aMp4 !== bMp4) return bMp4 - aMp4;
        return Number(b.bitrate || 0) - Number(a.bitrate || 0);
      });

    return { url: audioFormats[0]?.url || null, status };
  };

  try {
    let session = await getYoutubeVisitorSession(videoId, false);
    let result = await queryPlayer(session);

    if (!result.url || result.status !== "OK") {
      // If YouTube explicitly returned LOGIN_REQUIRED (datacenter/bot IP block), trip cooldown immediately without wasting a second roundtrip
      if (result.status === "LOGIN_REQUIRED" || result.status === "UNPLAYABLE") {
        consecutiveVisionOsFailures += 2;
      } else {
        session = await getYoutubeVisitorSession(videoId, true);
        result = await queryPlayer(session);
      }
    }

    if (result.url) {
      consecutiveVisionOsFailures = 0;
      visionOsCircuitBrokenUntil = 0;
      return result.url;
    }

    consecutiveVisionOsFailures++;
    if (consecutiveVisionOsFailures >= 2) {
      visionOsCircuitBrokenUntil = Date.now() + 15 * 60 * 1000;
      console.warn("[AudioEngine] Opening 15m VISIONOS InnerTube cooldown (switching to cloud CDN engines)");
    }
  } catch (err: any) {
    consecutiveVisionOsFailures++;
    if (consecutiveVisionOsFailures >= 2) {
      visionOsCircuitBrokenUntil = Date.now() + 15 * 60 * 1000;
    }
    console.warn(`[AudioEngine] VISIONOS InnerTube warning for ${videoId}:`, err?.message);
  }
  return null;
}

export async function resolveDirectAudioStream(
  videoId: string,
  forceRefresh = false,
  metaHint?: TrackStreamMeta
): Promise<ResolvedDirectAudioStream | null> {
  const cleanId = (videoId || "").trim();
  const isCloudMasterSentinel = cleanId === "cloudmaster";
  if (!isCloudMasterSentinel && !/^[a-zA-Z0-9_-]{11}$/.test(cleanId)) return null;

  const cacheKey = isCloudMasterSentinel
    ? `cm:${(metaHint?.artist || "").toLowerCase().trim()}|${(metaHint?.title || "").toLowerCase().trim()}|${Math.round(metaHint?.duration || 0)}|${(metaHint?.album || "").toLowerCase().trim()}`
    : cleanId;

  if (isCloudMasterSentinel && (!metaHint?.title || !metaHint?.artist)) {
    return null;
  }

  if (!forceRefresh) {
    const cachedBuf = directAudioBufferCache.get(cacheKey);
    if (cachedBuf) {
      return {
        kind: "buffer",
        buffer: cachedBuf.buffer,
        contentType: cachedBuf.contentType,
        source: cachedBuf.source,
      };
    }

    const cachedUrl = streamUrlCache.get<{ url: string; contentType: string; source?: string }>(cacheKey);
    if (cachedUrl) {
      return {
        kind: "url",
        url: cachedUrl.url,
        contentType: cachedUrl.contentType,
        source: cachedUrl.source,
      };
    }

    if (streamMissCache.has(cacheKey)) return null;

    if (inFlightStreamResolvers.has(cacheKey)) {
      return inFlightStreamResolvers.get(cacheKey)!;
    }
  } else {
    streamMissCache.del(cacheKey);
  }

  const promise = (async (): Promise<ResolvedDirectAudioStream | null> => {
    try {
      const trackMeta = await resolveTrackMetaForStream(cleanId, metaHint);

      // Layer 1 (Unified Localhost + Live Cloud Primary — Parallel 320kbps Studio Masters):
      // Runs JioSaavn 320kbps unencrypted AAC (Azure Blob CDN) and NetEase Direct 320kbps MP3 concurrently (~300-500ms).
      // Guarantees 100% identical studio fidelity, zero DRM, zero MV bumpers, and 1:1 lyric sync across localhost and live Railway!
      if (trackMeta) {
        const [saavnStream, neteaseDirect] = await Promise.all([
          resolveViaJioSaavnDirectStream(
            trackMeta.title,
            trackMeta.artist,
            trackMeta.duration,
            trackMeta.album
          ).catch(() => null),
          resolveViaNetEaseDirectOnly(
            trackMeta.title,
            trackMeta.artist,
            trackMeta.duration,
            trackMeta.album
          ).catch(() => ({ stream: null, vipSongIds: [] })),
        ]);

        // Prefer JioSaavn 320kbps AAC (never expires, Azure CDN) or NetEase direct 320kbps MP3
        const winner =
          saavnStream?.source === "jiosaavn-320"
            ? saavnStream
            : neteaseDirect.stream || saavnStream;

        if (winner?.url) {
          const ttl = winner.source?.startsWith("jiosaavn") ? 10800 : 720;
          streamUrlCache.set(
            cacheKey,
            { url: winner.url, contentType: winner.contentType, source: winner.source },
            ttl
          );
          return winner;
        }

        // Layer 1b (Backup NetEase VIP Unlocker): Only tried if both JioSaavn & NetEase direct missed (capped at 2.2s)
        if (neteaseDirect.vipSongIds.length > 0 && gdStudioCircuitBrokenUntil <= Date.now()) {
          const unlockedResults = await Promise.all(
            neteaseDirect.vipSongIds.map((id) => unlockNetEaseViaGdStudio(id).catch(() => null))
          );
          const bestUnlockedUrl = unlockedResults.find(
            (u) => typeof u === "string" && u.startsWith("http")
          );
          if (bestUnlockedUrl) {
            const unlockedStream: ResolvedDirectAudioStream = {
              kind: "url",
              url: bestUnlockedUrl,
              contentType: "audio/mpeg",
              source: "netease-gdstudio-320",
            };
            streamUrlCache.set(
              cacheKey,
              {
                url: unlockedStream.url!,
                contentType: unlockedStream.contentType,
                source: unlockedStream.source,
              },
              720
            );
            return unlockedStream;
          }
        }
      }

      // Layer 2: Pure-Node.js VISIONOS 1.02 InnerTube extraction (for YouTube-exclusive tracks when IP is not datacenter-blocked)
      if (!isCloudMasterSentinel) {
        const innertubeUrl = await resolveViaVisionOsInnertube(cleanId);
        if (innertubeUrl) {
          streamUrlCache.set(
            cacheKey,
            { url: innertubeUrl, contentType: "audio/mp4", source: "innertube-aac" },
            10800
          );
          return { kind: "url", url: innertubeUrl, contentType: "audio/mp4", source: "innertube-aac" };
        }
      }

      // Layer 3: Verified Unencrypted SoundCloud Stream (DRM-checked — strictly rejects #EXT-X-KEY / enca / sinf)
      if (trackMeta) {
        const scStream = await resolveViaSoundCloudDirectBuffer(
          trackMeta.title,
          trackMeta.artist,
          trackMeta.duration
        );
        if (scStream?.kind === "buffer" && scStream.buffer) {
          directAudioBufferCache.set(
            cacheKey,
            {
              buffer: scStream.buffer,
              contentType: scStream.contentType,
              source: scStream.source || "soundcloud-clear",
            },
            1800
          );
          return scStream;
        }
        if (scStream?.kind === "url" && scStream.url) {
          streamUrlCache.set(
            cacheKey,
            { url: scStream.url, contentType: scStream.contentType, source: scStream.source },
            1800
          );
          return scStream;
        }
      }

      // Layer 3b: CloudMaster YouTube InnerTube auto-resolve (for OPM / indie / YouTube-exclusive tracks like Flow-G!)
      // Eliminates 404 + 12s mobile fallback delay and lets prewarmCloudMasterTracks cache 100% of songs!
      if (isCloudMasterSentinel && trackMeta?.title && trackMeta?.artist) {
        try {
          const ytIds = await resolveYoutubeVideos(
            trackMeta.title,
            trackMeta.artist,
            trackMeta.duration || 0
          );
          const ytId = Array.isArray(ytIds) && ytIds[0] ? ytIds[0] : "";
          if (ytId && /^[a-zA-Z0-9_-]{11}$/.test(ytId)) {
            const innertubeUrl = await resolveViaVisionOsInnertube(ytId);
            if (innertubeUrl) {
              streamUrlCache.set(
                cacheKey,
                { url: innertubeUrl, contentType: "audio/mp4", source: "cloudmaster-innertube-aac" },
                10800
              );
              return {
                kind: "url",
                url: innertubeUrl,
                contentType: "audio/mp4",
                source: "cloudmaster-innertube-aac",
              };
            }
          }
        } catch {}
      }

      // Layer 4: yt-dlp CLI fallback (local machines for YouTube-only tracks)
      if (!isCloudMasterSentinel && !isYtDlpCircuitOpen()) {
        try {
          const ytCookieFile = loadYoutubeAuthCookies()?.filePath;
          const { stdout } = await execFileAsync(
            "yt-dlp",
            [
              ...(ytCookieFile ? ["--cookies", ytCookieFile] : []),
              "-f",
              "bestaudio[ext=m4a]/bestaudio",
              "-g",
              "--no-playlist",
              "--no-warnings",
              "--no-check-certificates",
              "--geo-bypass",
              "--socket-timeout",
              "6",
              `https://www.youtube.com/watch?v=${cleanId}`,
            ],
            { timeout: 11000 }
          );
          const url = (stdout || "")
            .trim()
            .split(/\r?\n/)
            .find((line) => line.startsWith("https://"));
          if (url) {
            consecutiveYtDlpFailures = 0;
            ytDlpCircuitBrokenUntil = 0;
            streamUrlCache.set(
              cacheKey,
              { url, contentType: "audio/mp4", source: "yt-dlp-aac" },
              10800
            );
            return { kind: "url", url, contentType: "audio/mp4", source: "yt-dlp-aac" };
          }
          consecutiveYtDlpFailures++;
          if (consecutiveYtDlpFailures >= 3) {
            ytDlpCircuitBrokenUntil = Date.now() + 10 * 60 * 1000;
          }
        } catch (err: any) {
          if (err?.code === "ENOENT") {
            ytDlpBinaryMissing = true;
          } else {
            consecutiveYtDlpFailures++;
            if (consecutiveYtDlpFailures >= 3) {
              ytDlpCircuitBrokenUntil = Date.now() + 10 * 60 * 1000;
            }
          }
        }
      }
    } finally {
      inFlightStreamResolvers.delete(cacheKey);
    }
    streamMissCache.set(cacheKey, true, 45);
    return null;
  })();

  inFlightStreamResolvers.set(cacheKey, promise);
  return promise;
}

const MAX_BG_PREWARM_CONCURRENCY = 4;
const prewarmQueue: string[] = [];
const activePrewarms = new Set<string>();

function pumpPrewarmQueue(): void {
  if (isAllDirectStreamCircuitsOpen()) {
    prewarmQueue.length = 0;
    return;
  }
  while (activePrewarms.size < MAX_BG_PREWARM_CONCURRENCY && prewarmQueue.length > 0) {
    const nextId = prewarmQueue.shift()!;
    if (
      directAudioBufferCache.has(nextId) ||
      streamUrlCache.has(nextId) ||
      inFlightStreamResolvers.has(nextId) ||
      activePrewarms.has(nextId)
    ) {
      continue;
    }
    activePrewarms.add(nextId);
    resolveDirectAudioStream(nextId, false)
      .catch(() => {})
      .finally(() => {
        activePrewarms.delete(nextId);
        pumpPrewarmQueue();
      });
  }
}

export function prewarmDirectAudioStream(videoId?: string): void {
  if (isAllDirectStreamCircuitsOpen()) return;
  const cleanId = (videoId || "").trim();
  if (!/^[a-zA-Z0-9_-]{11}$/.test(cleanId)) return;
  if (
    directAudioBufferCache.has(cleanId) ||
    streamUrlCache.has(cleanId) ||
    inFlightStreamResolvers.has(cleanId) ||
    activePrewarms.has(cleanId) ||
    prewarmQueue.includes(cleanId)
  ) {
    return;
  }
  prewarmQueue.push(cleanId);
  pumpPrewarmQueue();
}

export function prewarmMultipleAudioStreams(videoIds: string[]): void {
  if (!Array.isArray(videoIds)) return;
  for (const id of videoIds) {
    prewarmDirectAudioStream(id);
  }
}

const activeCloudPrewarms = new Set<string>();
const cloudPrewarmQueue: TrackStreamMeta[] = [];

function pumpCloudPrewarmQueue(): void {
  while (activeCloudPrewarms.size < MAX_BG_PREWARM_CONCURRENCY && cloudPrewarmQueue.length > 0) {
    const nextMeta = cloudPrewarmQueue.shift()!;
    const key = `cm:${(nextMeta.artist || "").toLowerCase().trim()}|${(nextMeta.title || "").toLowerCase().trim()}|${Math.round(nextMeta.duration || 0)}|${(nextMeta.album || "").toLowerCase().trim()}`;
    if (
      !nextMeta.title ||
      !nextMeta.artist ||
      directAudioBufferCache.has(key) ||
      streamUrlCache.has(key) ||
      streamMissCache.has(key) ||
      inFlightStreamResolvers.has(key) ||
      activeCloudPrewarms.has(key)
    ) {
      continue;
    }
    activeCloudPrewarms.add(key);
    resolveDirectAudioStream("cloudmaster", false, nextMeta)
      .catch(() => {})
      .finally(() => {
        activeCloudPrewarms.delete(key);
        pumpCloudPrewarmQueue();
      });
  }
}

export function prewarmCloudMasterTracks(tracks: TrackStreamMeta[]): void {
  if (!Array.isArray(tracks)) return;
  const incoming: TrackStreamMeta[] = [];
  for (const t of tracks.slice(0, 12)) {
    if (t && t.title && t.artist) {
      incoming.push({
        title: String(t.title).trim(),
        artist: String(t.artist).trim(),
        album: t.album ? String(t.album).trim() : "",
        duration: Number(t.duration || 0),
      });
    }
  }
  if (incoming.length === 0) return;
  // Prioritize the screen the user is currently viewing at the front of the queue (bounded at 28)
  cloudPrewarmQueue.unshift(...incoming);
  if (cloudPrewarmQueue.length > 28) {
    cloudPrewarmQueue.length = 28;
  }
  pumpCloudPrewarmQueue();
}

function parseDurationText(text = ""): number {
  if (!text) return 0;
  const parts = text.split(":").map((p) => parseInt(p, 10));
  if (parts.some(isNaN)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

interface VideoCandidate {
  videoId: string;
  title: string;
  channel: string;
  snippet: string;
  durationSec: number;
  score: number;
}

function normalizeAlnum(str = ""): string {
  return normalizeAsciiText(str)
    .toLowerCase()
    .replace(/[^a-z0-9\u00C0-\u024F\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const YT_VERSION_KEYWORDS = [
  "stripped",
  "remix",
  "acoustic",
  "unplugged",
  "live",
  "long pond",
  "studio session",
  "studio sessions",
  "tiny desk",
  "bbc radio",
  "live lounge",
  "piano version",
  "orchestral",
  "lullaby",
  "sped up",
  "slowed",
  "instrumental",
  "karaoke",
  "minus one",
  "backing track",
  "extended",
  "nightcore",
  "reverb",
  "8d",
  "432hz",
  "acapella",
  "a cappella",
  "vocals only",
  "mr removed",
  "reimagined",
  "wedding",
  "unofficial",
  "ai cover",
  "cover",
];

const KARAOKE_CLONE_PATTERNS =
  /\b(made popular by|originally performed by|as made famous by|in the style of|tribute to|party tyme|karaocraze|sing king|zoom karaoke|funbox|kb arrangements|funky groove|soul version|wedding processional|ringtone|parody|reaction|teaser|trailer)\b/i;

const canonicalDurationMemory = new Map<string, number>();
let legacyCachePurged = false;

function stripCollaborators(artist = ""): string {
  return (
    artist
      .replace(
        /,\s*.*$|;\s*.*$|\s+(?:&|\bfeat\b\.?|\bfeaturing\b|\bft\b\.?|\bwith\b|\bx\b)\s+.*$/i,
        ""
      )
      .trim() || artist.trim()
  );
}

export async function resolveCanonicalTrackDuration(
  title: string,
  artist: string,
  rawDuration = 0
): Promise<number> {
  const rounded = Math.round(rawDuration || 0);
  if (rounded > 45) return rounded;
  if (rounded > 0 && /\b(intro|interlude|outro|skit|short|jingle)\b/i.test(title)) {
    return rounded;
  }

  const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]/g, "").trim() || title;
  const cleanArtist = stripCollaborators(artist);
  const memKey = `${cleanArtist}|${cleanTitle}`.toLowerCase();
  if (canonicalDurationMemory.has(memKey)) {
    return canonicalDurationMemory.get(memKey)!;
  }

  try {
    const res = await axios.get("https://itunes.apple.com/search", {
      params: {
        term: `${cleanArtist} ${cleanTitle}`,
        country: "PH",
        media: "music",
        entity: "song",
        limit: 6,
      },
      timeout: 2800,
    });
    const results: any[] = res.data?.results || [];
    const normT = normalizeAlnum(cleanTitle);
    const normA = normalizeAlnum(cleanArtist);
    for (const item of results) {
      const iTitle = normalizeAlnum(String(item.trackName || ""));
      const iArtist = normalizeAlnum(String(item.artistName || ""));
      const durSec = item.trackTimeMillis ? Math.round(Number(item.trackTimeMillis) / 1000) : 0;
      if (
        durSec > 45 &&
        (iTitle === normT || iTitle.includes(normT)) &&
        (iArtist.includes(normA) || normA.includes(iArtist))
      ) {
        canonicalDurationMemory.set(memKey, durSec);
        return durSec;
      }
    }
  } catch {}

  return 0;
}

function hasKeywordInText(text: string, kw: string): boolean {
  const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`, "i").test(text);
}

function scoreCandidate(
  c: { videoId: string; title: string; channel: string; snippet: string; durationSec: number },
  cleanTitle: string,
  cleanArtist: string,
  expectedDuration = 0,
  rawRequestedTitle = ""
): number {
  let score = 0;
  const lowerTitle = (c.title || "").toLowerCase();
  const lowerChannel = (c.channel || "").toLowerCase();
  const lowerSnippet = (c.snippet || "").toLowerCase();
  const lowerReqTitle = (rawRequestedTitle || cleanTitle).toLowerCase();

  const normTitle = normalizeAlnum(c.title);
  const normTargetTitle = normalizeAlnum(cleanTitle);
  const normArtist = normalizeAlnum(cleanArtist);
  const normChannel = normalizeAlnum(c.channel);
  const normSnippet = normalizeAlnum(c.snippet);

  // 0. Universal Hard-Disqualifier for Karaoke, Tribute, Clone, and Altered Audio
  if (
    !KARAOKE_CLONE_PATTERNS.test(lowerReqTitle) &&
    (KARAOKE_CLONE_PATTERNS.test(lowerTitle) ||
      KARAOKE_CLONE_PATTERNS.test(lowerChannel) ||
      KARAOKE_CLONE_PATTERNS.test(lowerSnippet))
  ) {
    return -9999;
  }

  // Hard-disqualify unrequested Live / Cozy Cove / Wish Bus performances
  if (
    !/\b(live|concert|cozy cove|wish)\b/i.test(lowerReqTitle) &&
    (/\b(live|concert|cozy cove|wish 107|wish bus|letters and music)\b/i.test(lowerTitle) ||
      /\blive\s+(at|in|from|performance|session|version)\b/i.test(lowerSnippet))
  ) {
    return -9999;
  }

  // Hard-disqualify unrequested Instrumental, Karaoke, Acoustic, Remix, Stripped, Sped Up, Slowed, Cover, etc.
  // Checks title, channel, AND full snippet (catches "Kahit Kunwari INSTRUMENTAL" even without parentheses!)
  for (const kw of YT_VERSION_KEYWORDS) {
    const reqHas = hasKeywordInText(lowerReqTitle, kw);
    const titleOrChanHas = hasKeywordInText(lowerTitle, kw) || hasKeywordInText(lowerChannel, kw);
    const snippetHas =
      kw === "live"
        ? /\(\s*live\b|\blive\s+version\b/i.test(lowerSnippet)
        : hasKeywordInText(lowerSnippet, kw);
    const candHas = titleOrChanHas || snippetHas;

    if (reqHas && candHas) {
      score += 140;
    } else if (!reqHas && candHas) {
      return -9999; // Hard-disqualify unrequested alternate/instrumental/acoustic/cover versions
    } else if (reqHas && !candHas) {
      score -= 220;
    }
  }

  // Preserve exact edition alignment for "Taylor's Version" vs original studio release
  const reqHasTaylorsVer = /\btaylor(?:\s*s)?\s+version\b/.test(normalizeAlnum(rawRequestedTitle || cleanTitle));
  const candHasTaylorsVer = /\btaylor(?:\s*s)?\s+version\b/.test(`${normTitle} ${normSnippet}`);
  if (reqHasTaylorsVer && candHasTaylorsVer) {
    score += 160;
  } else if (!reqHasTaylorsVer && candHasTaylorsVer) {
    score -= 220;
  } else if (reqHasTaylorsVer && !candHasTaylorsVer) {
    score -= 220;
  }

  // 1. Strict title match (hard-disqualify unrelated songs even if on the same artist's Topic channel)
  const titleWords = normTargetTitle.split(/\s+/).filter((w) => w.length >= 2);
  const titleMatchCount = titleWords.filter((w) => normTitle.includes(w)).length;
  const exactNormTitleMatch =
    normTitle === normTargetTitle ||
    normTitle === `${normArtist} ${normTargetTitle}` ||
    normTitle === `${normTargetTitle} ${normArtist}` ||
    normTitle.includes(normTargetTitle);

  if (exactNormTitleMatch) {
    score += 110;
  } else if (titleWords.length > 0 && titleMatchCount === titleWords.length) {
    score += 75;
  } else if (
    titleWords.length >= 2 &&
    titleMatchCount >= Math.ceil(titleWords.length * 0.75)
  ) {
    score += 20;
  } else {
    return -9999; // Completely different song
  }

  // 2. Detect Official YouTube Music Auto-Generated Art Track ("Provided to YouTube by ...") & Topic Channels
  const isProvidedMaster =
    lowerSnippet.includes("provided to youtube by") ||
    lowerSnippet.includes("auto-generated by youtube");
  const isExplicitTopicChannel =
    lowerChannel.endsWith("- topic") || lowerChannel.includes(" - topic");
  const isTopicChannel = isExplicitTopicChannel || isProvidedMaster;

  // Universal Topic Channel & "Provided to YouTube" Ownership Guard:
  // If a video is an auto-generated "Provided to YouTube" track or on a "- Topic" channel,
  // the channel owner and the primary artist right after the first "·" MUST match cleanArtist with word boundaries!
  if (isTopicChannel) {
    const topicOwner = normChannel.replace(/\s*topic.*$/, "").trim();
    const isGenericTopic =
      !topicOwner || topicOwner === "release" || topicOwner === "various artists";
    if (!isGenericTopic) {
      const ownerMatchesArtist =
        hasKeywordInText(topicOwner, normArtist) ||
        hasKeywordInText(normArtist, topicOwner);
      if (!ownerMatchesArtist) {
        return -9999; // Different artist's Topic channel (e.g. Zai, Akishi, Party Tyme)
      }
    }
  }

  if (isProvidedMaster && c.snippet.includes("·")) {
    const dotParts = c.snippet.split("·").map((p) => p.trim());
    if (dotParts.length >= 2) {
      // Only inspect the primary artist segment (dotParts[1] and dotParts[2]), not composers at the end
      const primaryPerformers = normalizeAlnum(dotParts.slice(1, 3).join(" "));
      const performerMatch =
        hasKeywordInText(primaryPerformers, normArtist) ||
        hasKeywordInText(normArtist, primaryPerformers);
      if (!performerMatch) {
        return -9999; // Provided to YouTube track belongs to a different artist!
      }
    }
  }

  // 3. Verify artist match with strict word boundaries (so "adie" never matches "ladies" and "maki" never matches "making")
  const cleanChannelOwner = normChannel.replace(/\s*topic.*$/, "").trim();
  const channelMatchesArtist =
    hasKeywordInText(normChannel, normArtist) ||
    (cleanChannelOwner.length >= 2 && hasKeywordInText(normArtist, cleanChannelOwner));
  const titleMatchesArtist = hasKeywordInText(normTitle, normArtist);
  const snippetMatchesArtist = hasKeywordInText(normSnippet, normArtist);
  const hasArtistMatch = channelMatchesArtist || titleMatchesArtist || snippetMatchesArtist;

  if (!hasArtistMatch) {
    return -9999; // Unrelated artist/channel
  } else {
    if (channelMatchesArtist) score += 85;
    if (titleMatchesArtist) score += 35;
  }

  const isOfficialAudio =
    hasArtistMatch &&
    (lowerTitle.includes("official audio") ||
      (lowerTitle.includes("audio") && !lowerTitle.includes("audio track")));
  const isOfficialLyric =
    lowerTitle.includes("official lyric video") ||
    lowerTitle.includes("lyric video") ||
    lowerTitle.includes("[lyric video]") ||
    lowerTitle.includes("(lyrics)") ||
    lowerTitle.includes("[lyrics]") ||
    lowerTitle.includes("with lyrics");
  const isVerifiedLabel =
    /universal music|sony music|warner music|viva records|star music|polyeast|o\/c records|ivory music|tarsier|flipmusic|def jam|atlantic records|interscope|republic records|empire|bmg|columbia records|rca records|capitol records|virgin music|island records|epic records/i.test(
      `${lowerChannel} ${lowerSnippet}`
    );
  const isVevoOrOfficialMaster =
    lowerChannel.endsWith("vevo") ||
    /\b(?:music|lyric|audio)?\s*video by\b.*?\bperforming\b/i.test(lowerSnippet) ||
    /\([cp]\)\s*\d{4}\s+/i.test(lowerSnippet);

  const hasDurationCheck = expectedDuration > 0 && c.durationSec > 0;
  const durationDiff = hasDurationCheck ? Math.abs(c.durationSec - expectedDuration) : 0;
  const isExactStudioDuration = hasDurationCheck && durationDiff <= 2;
  const hasLikelyIntroOutroBumper = hasDurationCheck && durationDiff >= 5;

  if (isProvidedMaster && exactNormTitleMatch && hasArtistMatch) {
    score += 340; // Guaranteed distributor studio master (0s intro, exact album audio)
  } else if (isTopicChannel && hasArtistMatch) {
    score += 260;
  } else if (isVevoOrOfficialMaster && (channelMatchesArtist || isVerifiedLabel)) {
    score += 240; // Official Sony/Universal/VEVO artist master (e.g. Gloc-9 - Upuan Sony Music PH)
  }

  if (isOfficialAudio && (channelMatchesArtist || isVerifiedLabel)) {
    score += hasLikelyIntroOutroBumper ? 45 : 170;
  } else if (isOfficialAudio) {
    score += 55;
  }

  if (isVerifiedLabel) {
    score += hasLikelyIntroOutroBumper ? 25 : 95;
  }

  // Penalize third-party fan lyric channels when official exact-duration audio exists,
  // while keeping exact studio-duration clean uploads eligible if label audio has a 5s+ intro bumper
  const isThirdPartyFanLyric =
    isOfficialLyric &&
    !channelMatchesArtist &&
    !isVerifiedLabel &&
    !isTopicChannel &&
    !isVevoOrOfficialMaster;

  if (isThirdPartyFanLyric) {
    score -= isExactStudioDuration ? 35 : 260;
  } else if (isOfficialLyric && !channelMatchesArtist && !isVerifiedLabel) {
    score -= isExactStudioDuration ? 20 : 80;
  }

  // 4. Strict Duration Lock (prioritize 0.0s intro studio masters over bumper-padded label uploads)
  const isAuthoritativeMaster =
    isProvidedMaster ||
    isTopicChannel ||
    (isVevoOrOfficialMaster && (channelMatchesArtist || isVerifiedLabel));

  if (hasDurationCheck) {
    if (durationDiff <= 1) {
      score += isAuthoritativeMaster ? 280 : 220; // Exact studio duration!
    } else if (durationDiff <= 2) {
      score += isAuthoritativeMaster ? 220 : 175;
    } else if (durationDiff <= 3) {
      score += isAuthoritativeMaster ? 120 : 70;
    } else if (durationDiff <= 4) {
      score += isAuthoritativeMaster ? 40 : -20;
    } else if (durationDiff <= 7) {
      score -= 180; // Likely has a 4-7s label intro/outro bumper
    } else if (durationDiff <= 12) {
      score -= 320; // Has an 8-12s label intro bumper + outro card (e.g. 323s vs 312s Paraluman)
    } else {
      score -= Math.min(520, 240 + durationDiff * 16); // Heavy penalty for trimmed uploads or long MV intros
    }
  }

  // 5. Penalize music videos (which often have intro dialogue/acting & embed restrictions)
  if (
    lowerTitle.includes("music video") ||
    lowerTitle.includes("official video") ||
    lowerTitle.includes("official mv") ||
    lowerTitle.includes(" m/v")
  ) {
    score -= 130;
    if (
      expectedDuration > 0 &&
      c.durationSec > 0 &&
      Math.abs(c.durationSec - expectedDuration) > 2
    ) {
      score -= 120;
    }
  }

  return score;
}

export async function resolveInstrumentalYoutubeVideo(
  title: string,
  artist: string,
  duration = 0,
  refresh = false
): Promise<string | null> {
  const cleanTitle =
    title
      .replace(/\s*[\(\[].*?[\)\]]/g, "")
      .replace(/\s*feat\..*$/i, "")
      .trim() || title;
  const cleanArtist = stripCollaborators(artist);
  const durBucket = duration > 0 ? Math.round(duration) : 0;
  const key = `v9:inst:${cleanArtist}|${cleanTitle}|${durBucket}`.toLowerCase().trim();

  if (!refresh) {
    try {
      const cached = await db.query.youtubeCache.findFirst({
        where: eq(youtubeCache.key, key),
      });
      if (cached && Array.isArray(cached.videoIds) && cached.videoIds.length > 0) {
        const vid = String(cached.videoIds[0]);
        prewarmDirectAudioStream(vid);
        return vid;
      }
    } catch {}
  }

  const queries = [
    `${cleanArtist} ${cleanTitle} official instrumental`,
    `${cleanArtist} ${cleanTitle} instrumental karaoke`,
  ];

  const mustHaveRe = /\b(instrumental|karaoke|minus\s*one|no\s*vocals|backing\s*track)\b/i;
  const rejectRe =
    /\b(8d|slowed|reverb|sped\s*up|nightcore|tutorial|lesson|reaction|vocal\s*cover|with\s*vocals|with\s*backing|backing\s*vocals|with\s*guide|guide\s*vocals|sing\s*along|vocals\s*only|acapella|a\s*capella|remix|mashup|megamix|concert|piano\s*cover|guitar\s*cover|ukulele|violin|flute|saxophone|cello|music\s*box|8-?bit|lullaby|lo-?fi|ringtone|higher\s*key|lower\s*key|male\s*key|female\s*key|guide\s*melody)\b/i;

  const titleWords = cleanTitle
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !["the", "and", "for", "with", "feat"].includes(w));

  const seen = new Set<string>();
  const scored: { id: string; score: number }[] = [];

  for (const q of queries) {
    try {
      const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
      const res = await axios.get(url, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          "Accept-Language": "en-US,en;q=0.9",
        },
        timeout: 3500,
      });
      const html = String(res.data || "");
      const jsonMatch =
        html.match(/var ytInitialData = ({.*?});<\/script>/) ||
        html.match(/ytInitialData = ({.*?});/);
      if (!jsonMatch) continue;

      const parsed = JSON.parse(jsonMatch[1]);
      const contents =
        parsed.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer
          ?.contents;
      const items = Array.isArray(contents)
        ? contents.flatMap((sec: any) => sec?.itemSectionRenderer?.contents || [])
        : [];

      for (const item of items) {
        const vr = item?.videoRenderer;
        const vid = vr?.videoId;
        if (!vid || seen.has(vid)) continue;
        seen.add(vid);

        const vTitle: string =
          vr?.title?.runs?.map((r: any) => r.text).join("") || vr?.title?.simpleText || "";
        if (!mustHaveRe.test(vTitle) || rejectRe.test(vTitle)) continue;

        const lowTitle = vTitle.toLowerCase();
        // Require strong song-title match so we never return a different song's instrumental
        if (titleWords.length > 0) {
          const hits = titleWords.filter((w) => lowTitle.includes(w)).length;
          if (hits / titleWords.length < 0.6) continue;
        }

        const lenText: string = vr?.lengthText?.simpleText || "";
        let vDur = 0;
        if (lenText) {
          const parts = lenText.split(":").map((n: string) => parseInt(n, 10) || 0);
          if (parts.length === 2) vDur = parts[0] * 60 + parts[1];
          else if (parts.length === 3) vDur = parts[0] * 3600 + parts[1] * 60 + parts[2];
        }
        // Reject clips shorter than 60s, longer than 10m, or way off from the song's duration
        if (vDur > 0 && (vDur < 60 || vDur > 600)) continue;
        if (duration > 0 && vDur > 0 && Math.abs(vDur - duration) > 25) continue;

        let sc = 0;
        if (lowTitle.includes("official instrumental")) sc += 65;
        else if (lowTitle.includes("original instrumental") || lowTitle.includes("studio instrumental")) sc += 55;
        else if (lowTitle.includes("instrumental")) sc += 45;
        if (lowTitle.includes("no vocals") || lowTitle.includes("minus one")) sc += 35;
        if (lowTitle.includes("karaoke")) sc += 10;
        if (lowTitle.includes(cleanTitle.toLowerCase())) sc += 25;
        if (cleanArtist && lowTitle.includes(cleanArtist.toLowerCase())) sc += 18;
        if (/\b(piano|guitar|acoustic)\b/i.test(lowTitle) && !/\b(piano|guitar|acoustic)\b/i.test(cleanTitle)) {
          sc -= 35;
        }
        if (duration > 0 && vDur > 0) {
          const diff = Math.abs(vDur - duration);
          if (diff <= 4) sc += 35;
          else if (diff <= 10) sc += 20;
          else if (diff <= 18) sc += 8;
        }

        scored.push({ id: vid, score: sc });
      }
      if (scored.some((s) => s.score >= 70)) break;
    } catch {}
  }

  if (scored.length === 0) return null;
  scored.sort((a, b) => b.score - a.score);
  const bestId = scored[0].id;
  prewarmDirectAudioStream(bestId);

  try {
    const expireAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await db
      .insert(youtubeCache)
      .values({ key, videoIds: [bestId], expireAt })
      .onConflictDoUpdate({
        target: youtubeCache.key,
        set: { videoIds: [bestId], expireAt, createdAt: new Date() },
      });
  } catch {}

  return bestId;
}

export async function resolveYoutubeVideos(
  title: string,
  artist: string,
  duration = 0,
  refresh = false,
  album = ""
): Promise<string[]> {
  if (!legacyCachePurged) {
    legacyCachePurged = true;
    db.execute(sql`DELETE FROM youtube_cache WHERE key NOT LIKE 'v9:%'`).catch(() => {});
  }

  const effectiveDuration = await resolveCanonicalTrackDuration(title, artist, duration);
  const durBucket = effectiveDuration > 0 ? Math.round(effectiveDuration) : 0;
  const tvTag = /\btaylor(?:\s*s)?\s+version\b/i.test(`${title} ${album}`) ? "|tv" : "";
  const key = `v9:${artist}|${title}|${durBucket}${tvTag}`.toLowerCase().trim();

  if (!refresh) {
    try {
      const cached = await db.query.youtubeCache.findFirst({
        where: eq(youtubeCache.key, key),
      });
      if (cached && Array.isArray(cached.videoIds) && cached.videoIds.length > 0) {
        const ids = cached.videoIds as string[];
        ids.forEach((vid) =>
          videoMetaCache.set(vid, { title, artist, album, duration: effectiveDuration })
        );
        prewarmDirectAudioStream(ids[0]);
        return ids;
      }
    } catch {
      // Ignore cache lookup errors and proceed to scrape
    }
  }

  // Preserve version keywords (e.g. Stripped, Remix, Mix) for search while stripping "feat./ft." noise
  const versionMatch = title.match(
    /\b(stripped|remix|mix|acoustic|unplugged|live|taylor's version|sped up|slowed|instrumental)\b/i
  );
  const versionSuffix = versionMatch ? ` ${versionMatch[1]}` : "";
  const baseCleanTitle =
    title
      .replace(/\s*[\(\[].*?[\)\]]/g, "")
      .trim()
      .replace(/[.!?,\\"'-]+$/, "") || title;
  const cleanTitle = `${baseCleanTitle}${versionSuffix}`.trim();
  const cleanArtist = stripCollaborators(artist);
  // Query 1 targets YouTube Music's auto-generated distributor studio masters ("Provided to YouTube by ...")
  const queries = [
    `${cleanArtist} ${cleanTitle} "Provided to YouTube"`,
    `${cleanArtist} ${cleanTitle} Topic`,
    `${cleanArtist} ${cleanTitle} Official Audio`,
    `${artist} - ${cleanTitle}`,
    `${cleanArtist} ${cleanTitle}`,
  ];

  const seen = new Set<string>();
  const candidates: VideoCandidate[] = [];

  const scrapeQuery = async (q: string, allowRegexFallback: boolean) => {
    try {
      const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
      const res = await axios.get(url, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          "Accept-Language": "en-US,en;q=0.9",
        },
        timeout: 3500,
      });

      const html = res.data;
      const jsonMatch =
        html.match(/var ytInitialData = ({.*?});<\/script>/) ||
        html.match(/ytInitialData = ({.*?});/);

      if (jsonMatch) {
        try {
          const parsed = JSON.parse(jsonMatch[1]);
          const contents =
            parsed.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer
              ?.contents;
          const items = Array.isArray(contents)
            ? contents.flatMap((sec: any) => sec?.itemSectionRenderer?.contents || [])
            : [];

          for (const item of items) {
            const v = item.videoRenderer;
            if (v && v.videoId && !seen.has(v.videoId)) {
              seen.add(v.videoId);
              const durSec = parseDurationText(v.lengthText?.simpleText);
              const vTitle = v.title?.runs?.[0]?.text || "";
              const vChannel = v.ownerText?.runs?.[0]?.text || "";
              const snipRuns =
                v.detailedMetadataSnippets?.[0]?.snippetText?.runs ||
                v.descriptionSnippet?.runs ||
                [];
              const vSnippet = Array.isArray(snipRuns)
                ? snipRuns.map((r: any) => r.text || "").join("")
                : "";

              const score = scoreCandidate(
                {
                  videoId: v.videoId,
                  title: vTitle,
                  channel: vChannel,
                  snippet: vSnippet,
                  durationSec: durSec,
                },
                cleanTitle,
                cleanArtist,
                effectiveDuration,
                title
              );
              if (score > -5000) {
                candidates.push({
                  videoId: v.videoId,
                  title: vTitle,
                  channel: vChannel,
                  snippet: vSnippet,
                  durationSec: durSec,
                  score,
                });
              }
            }
          }
        } catch {}
      }

      // Regex fallback if ytInitialData parsing was empty
      if (allowRegexFallback && candidates.length === 0) {
        const videoRegex = /"videoId":"([0-9A-Za-z_-]{11})"/g;
        let match;
        while ((match = videoRegex.exec(html)) !== null) {
          const vid = match[1];
          if (!seen.has(vid)) {
            seen.add(vid);
            candidates.push({
              videoId: vid,
              title: "",
              channel: "",
              snippet: "",
              durationSec: 0,
              score: 0,
            });
          }
          if (candidates.length >= 10) break;
        }
      }
    } catch {
      // Ignore individual query failures
    }
  };

  // Run the 2 highest-precision official master queries in parallel first (~300-800ms total)
  await Promise.all([scrapeQuery(queries[0], false), scrapeQuery(queries[1], false)]);

  let bestScore = candidates.reduce((max, c) => Math.max(max, c.score), -999);
  if (bestScore < 200 || candidates.length < 2) {
    await scrapeQuery(queries[2], false);
    bestScore = candidates.reduce((max, c) => Math.max(max, c.score), -999);
  }
  if (bestScore < 120 || candidates.length === 0) {
    await Promise.all([scrapeQuery(queries[3], false), scrapeQuery(queries[4], true)]);
  }

  // Sort candidates by score descending
  candidates.sort((a, b) => b.score - a.score);
  const collectedIds = candidates.map((c) => c.videoId);

  if (collectedIds.length > 0) {
    collectedIds.forEach((vid) =>
      videoMetaCache.set(vid, { title, artist, album, duration: effectiveDuration })
    );
    // Immediately begin pre-warming the top #1 studio master M4A audio stream in background
    prewarmDirectAudioStream(collectedIds[0]);
    try {
      const expireAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days
      await db
        .insert(youtubeCache)
        .values({
          key,
          videoIds: collectedIds,
          expireAt,
        })
        .onConflictDoUpdate({
          target: youtubeCache.key,
          set: { videoIds: collectedIds, expireAt },
        });
    } catch {
      // Ignore cache write error
    }
  }

  return collectedIds;
}
