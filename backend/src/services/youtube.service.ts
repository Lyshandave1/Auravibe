import axios from "axios";
import { db } from "../db/index.js";
import { youtubeCache } from "../db/schema.js";
import { eq, sql } from "drizzle-orm";
import { execFile } from "child_process";
import { promisify } from "util";
import NodeCache from "node-cache";

const execFileAsync = promisify(execFile);

// Cache direct googlevideo.com / NetEase 320kbps URLs (3h) and SoundCloud fMP4 Buffers (30m, capped at 20 tracks in RAM)
const streamUrlCache = new NodeCache({ stdTTL: 10800, checkperiod: 600 });
const directAudioBufferCache = new NodeCache({ stdTTL: 1800, checkperiod: 300, maxKeys: 20 });
const videoMetaCache = new NodeCache({ stdTTL: 86400, checkperiod: 1200 });

export interface ResolvedDirectAudioStream {
  kind: "url" | "buffer";
  url?: string;
  buffer?: Buffer;
  contentType: string;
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

function isYtDlpCircuitOpen(): boolean {
  return IS_CLOUD_DATACENTER || ytDlpBinaryMissing || ytDlpCircuitBrokenUntil > Date.now();
}

function isVisionOsCircuitOpen(): boolean {
  return IS_CLOUD_DATACENTER || visionOsCircuitBrokenUntil > Date.now();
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
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await axios.get("https://music-api.gdstudio.xyz/api.php", {
        params: { types: "url", source: "netease", id: songId, br: 320 },
        timeout: 5500,
        headers: GDSTUDIO_BROWSER_HEADERS,
      });
      const url = typeof res.data?.url === "string" ? res.data.url.trim() : "";
      if (url.startsWith("http")) {
        return url;
      }
      return null;
    } catch (err: any) {
      const status = err?.response?.status;
      if (attempt === 0 && (status === 503 || status === 429 || !status)) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
      console.warn(`[AudioEngine] GDStudio unlock warning for NetEase ${songId}:`, err?.message);
      return null;
    }
  }
  return null;
}

export async function resolveViaNetEaseDirectStream(
  title: string,
  artist: string,
  expectedDuration: number,
  targetAlbum = ""
): Promise<ResolvedDirectAudioStream | null> {
  const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]/g, "").trim() || title;
  const cleanArtist = stripCollaborators(artist);
  if (!cleanTitle || !cleanArtist) return null;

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
      timeout: 3800,
    });

    const expectedPerformers = splitExpectedPerformers(artist, title);
    const primaryExpected = expectedPerformers[0] || normalizeAlnum(cleanArtist);
    const normTargetTitle = normalizeAlnum(cleanTitle);
    const normTargetAlbum = normalizeAlnum(stripOfficialCloudSuffixes(targetAlbum));
    const reqContextNorm = normalizeAlnum(`${title} ${targetAlbum}`);
    const reqWantsTaylorsVersion = /\btaylors?\s+version\b/.test(reqContextNorm);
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
        const candIsTaylorsVersion = /\btaylors?\s+version\b/.test(candContextNorm);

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

    if (!scoredCandidates.length) return null;

    const topCandidates = scoredCandidates.slice(0, 4).map((e) => e.song);

    // Batch-check direct NetEase URLs once, then iterate STRICTLY IN RANK ORDER (#1 studio master first!)
    // Never skip a #1 VIP studio master in favor of a lower-ranked free compilation track!
    const idsParam = `[${topCandidates.map((s) => s.id).join(",")}]`;
    const playRes = await axios
      .get(
        `https://music.163.com/api/song/enhance/player/url?ids=${encodeURIComponent(idsParam)}&br=320000`,
        { headers, timeout: 3500 }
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
          kind: "url",
          url: directMatch.url,
          contentType: "audio/mpeg",
        };
      }

      // Candidate is VIP-locked (fee === 1) on direct NetEase API — unlock genuine 320kbps master via GDStudio immediately!
      const unlockedUrl = await unlockNetEaseViaGdStudio(song.id);
      if (unlockedUrl) {
        return {
          kind: "url",
          url: unlockedUrl,
          contentType: "audio/mpeg",
        };
      }
    }
  } catch (err: any) {
    console.warn("[AudioEngine] NetEase stream lookup warning:", err?.message);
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

  const queryTracks = async (cid: string) =>
    axios.get("https://api-v2.soundcloud.com/search/tracks", {
      params: { q: `${cleanTitle} ${cleanArtist}`, client_id: cid, limit: 15 },
      timeout: 4000,
    });

  try {
    let cid = cachedSoundCloudClientId;
    let searchRes;
    try {
      searchRes = await queryTracks(cid);
    } catch (err: any) {
      if (err?.response?.status === 401 || err?.response?.status === 403) {
        cid = await refreshSoundCloudClientId();
        searchRes = await queryTracks(cid);
      } else {
        throw err;
      }
    }

    const collection: any[] = searchRes.data?.collection || [];
    const normTargetArtist = normalizeAlnum(cleanArtist);

    const candidates = collection
      .filter((t) => {
        const dSec = Math.round(Number(t.duration || 0) / 1000);
        const fSec = Math.round(Number(t.full_duration || 0) / 1000);
        // Reject 30s Go+ previews
        if (dSec < 90 || Math.abs(dSec - fSec) > 2) return false;
        const transcodings: any[] = t.media?.transcodings || [];
        const hasAac = transcodings.some((tr) => tr.preset === "aac_160k" || tr.preset === "aac_96k");
        if (!hasAac) return false;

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

    const best = candidates[0]?.track;
    if (!best) return null;

    const transcodings: any[] = best.media?.transcodings || [];
    const trans =
      transcodings.find((tr) => tr.preset === "aac_160k") ||
      transcodings.find((tr) => tr.preset === "aac_96k");
    if (!trans?.url) return null;

    const streamMeta = await axios.get(`${trans.url}?client_id=${encodeURIComponent(cid)}`, {
      timeout: 3500,
    });
    const m3u8Url = streamMeta.data?.url;
    if (!m3u8Url) return null;

    const m3u8Res = await axios.get(m3u8Url, { responseType: "text", timeout: 4000 });
    const m3u8Text = String(m3u8Res.data || "");
    const segmentUrls = m3u8Text.match(/https:\/\/[^\s"]+/g) || [];
    if (segmentUrls.length < 2 || segmentUrls.length > 90) return null;

    // Fetch fMP4 init.mp4 + all m4s audio segments concurrently from SoundCloud CloudFront CDN (~450ms total)
    const parts = await Promise.all(
      segmentUrls.map((segUrl) =>
        axios
          .get<ArrayBuffer>(segUrl, { responseType: "arraybuffer", timeout: 8000 })
          .then((r) => Buffer.from(r.data))
      )
    );
    const assembled = Buffer.concat(parts);
    if (assembled.length < 32768) return null;

    return {
      kind: "buffer",
      buffer: assembled,
      contentType: "audio/mp4",
    };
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
            Cookie: "PREF=hl=en&tz=UTC; SOCS=CAI",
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
          ...(session?.visitorData ? { "X-Goog-Visitor-Id": session.visitorData } : {}),
          Cookie: session?.cookieHeader || "PREF=hl=en&tz=UTC; SOCS=CAI",
        },
      }
    );

    const status = String(res.data?.playabilityStatus?.status || "");
    const formats: any[] = res.data?.streamingData?.adaptiveFormats || [];
    const audioFormats = formats
      .filter((f) => f && typeof f.url === "string" && String(f.mimeType || "").startsWith("audio/"))
      .sort((a, b) => {
        // Prefer audio/mp4 (AAC — 100% iOS Safari & mobile/desktop compatible) and pick highest bitrate first (e.g. 256kbps itag 141 > 128kbps itag 140)
        const aMp4 = String(a.mimeType || "").startsWith("audio/mp4") ? 1 : 0;
        const bMp4 = String(b.mimeType || "").startsWith("audio/mp4") ? 1 : 0;
        if (aMp4 !== bMp4) return bMp4 - aMp4;
        const bitrateDiff = Number(b.bitrate || 0) - Number(a.bitrate || 0);
        if (bitrateDiff !== 0) return bitrateDiff;
        const aIs140 = Number(a.itag) === 140 ? 1 : 0;
        const bIs140 = Number(b.itag) === 140 ? 1 : 0;
        return bIs140 - aIs140;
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
    const cachedBuf = directAudioBufferCache.get<Buffer>(cacheKey);
    if (cachedBuf) return { kind: "buffer", buffer: cachedBuf, contentType: "audio/mp4" };

    const cachedUrl = streamUrlCache.get<{ url: string; contentType: string }>(cacheKey);
    if (cachedUrl) return { kind: "url", url: cachedUrl.url, contentType: cachedUrl.contentType };

    if (inFlightStreamResolvers.has(cacheKey)) {
      return inFlightStreamResolvers.get(cacheKey)!;
    }
  }

  const promise = (async (): Promise<ResolvedDirectAudioStream | null> => {
    try {
      const trackMeta = await resolveTrackMetaForStream(cleanId, metaHint);

      // Layer 1 (Unified Localhost + Live Cloud Primary): Official 320kbps Studio Master (NetEase + GDStudio)
      // Ensures 100% identical audio fidelity, zero MV intro bumpers, and 1:1 lyric sync across localhost and live Railway!
      if (trackMeta) {
        const neteaseStream = await resolveViaNetEaseDirectStream(
          trackMeta.title,
          trackMeta.artist,
          trackMeta.duration,
          trackMeta.album
        );
        if (neteaseStream?.url) {
          // Signed NetEase MP3 CDN URLs carry an ~25-minute expiry window; cache for 12m to stay fresh
          streamUrlCache.set(
            cacheKey,
            { url: neteaseStream.url, contentType: neteaseStream.contentType },
            720
          );
          return neteaseStream;
        }
      }

      // Layer 2: Pure-Node.js VISIONOS 1.02 InnerTube extraction (for YouTube-exclusive tracks when IP is not datacenter-blocked)
      if (!isCloudMasterSentinel) {
        const innertubeUrl = await resolveViaVisionOsInnertube(cleanId);
        if (innertubeUrl) {
          streamUrlCache.set(cacheKey, { url: innertubeUrl, contentType: "audio/mp4" }, 10800);
          return { kind: "url", url: innertubeUrl, contentType: "audio/mp4" };
        }
      }

      // Layer 3: Verified SoundCloud 160kbps AAC fMP4 Buffer
      if (trackMeta) {
        const scBufferStream = await resolveViaSoundCloudDirectBuffer(
          trackMeta.title,
          trackMeta.artist,
          trackMeta.duration
        );
        if (scBufferStream?.buffer) {
          directAudioBufferCache.set(cacheKey, scBufferStream.buffer, 1800);
          return scBufferStream;
        }
      }

      // Layer 4: yt-dlp CLI fallback (local machines for YouTube-only tracks)
      if (!isCloudMasterSentinel && !isYtDlpCircuitOpen()) {
        try {
          const { stdout } = await execFileAsync(
            "yt-dlp",
            [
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
            streamUrlCache.set(cacheKey, { url, contentType: "audio/mp4" }, 10800);
            return { kind: "url", url, contentType: "audio/mp4" };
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
    return null;
  })();

  inFlightStreamResolvers.set(cacheKey, promise);
  return promise;
}

const MAX_BG_PREWARM_CONCURRENCY = 2;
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
  const reqHasTaylorsVer = /\btaylors?\s+version\b/.test(normalizeAlnum(rawRequestedTitle || cleanTitle));
  const candHasTaylorsVer = /\btaylors?\s+version\b/.test(`${normTitle} ${normSnippet}`);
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

export async function resolveYoutubeVideos(
  title: string,
  artist: string,
  duration = 0,
  refresh = false,
  album = ""
): Promise<string[]> {
  if (!legacyCachePurged) {
    legacyCachePurged = true;
    db.execute(sql`DELETE FROM youtube_cache WHERE key NOT LIKE 'v8:%'`).catch(() => {});
  }

  const effectiveDuration = await resolveCanonicalTrackDuration(title, artist, duration);
  const durBucket = effectiveDuration > 0 ? Math.round(effectiveDuration) : 0;
  const tvTag = /\btaylors?\s+version\b/i.test(`${title} ${album}`) ? "|tv" : "";
  const key = `v8:${artist}|${title}|${durBucket}${tvTag}`.toLowerCase().trim();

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

  for (let qIdx = 0; qIdx < queries.length; qIdx++) {
    if (qIdx >= 3 && candidates.length > 0) {
      const currentBest = candidates.reduce((max, c) => Math.max(max, c.score), -999);
      if (currentBest >= 120) break;
    }
    const q = queries[qIdx];
    try {
      const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
      const res = await axios.get(url, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          "Accept-Language": "en-US,en;q=0.9",
        },
        timeout: 6000,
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
      if (candidates.length === 0 && qIdx === queries.length - 1) {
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

      // Always run at least queries[0] ("Provided to YouTube") and queries[1] ("Topic")
      const bestScore = candidates.reduce((max, c) => Math.max(max, c.score), -999);
      if (qIdx >= 1 && candidates.length >= 6 && bestScore >= 280) break;
    } catch {
      // Continue to next query
    }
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
