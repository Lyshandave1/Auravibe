import axios from "axios";
import https from "https";
import { db } from "../db/index.js";
import {
  genres,
  categories,
  feedCache,
  topArtistsCache,
  searchCache,
  artistCache,
  songs,
} from "../db/schema.js";
import { eq, asc, inArray, sql } from "drizzle-orm";
import NodeCache from "node-cache";
import { Song } from "../types.js";

export interface RegionInfo {
  countryCode: string; // ISO-2 uppercase, e.g. "PH", "US", "GB", "JP"
  countryName: string; // e.g. "Philippines", "United States", "United Kingdom"
  city?: string;
}

export const DEFAULT_REGION: RegionInfo = {
  countryCode: "PH",
  countryName: "Philippines",
  city: "Manila",
};

export function normalizeRegion(region?: Partial<RegionInfo> | string | null): RegionInfo {
  const rawCode =
    typeof region === "string" ? region : region?.countryCode || DEFAULT_REGION.countryCode;
  const code = rawCode.trim().toUpperCase();
  const validCode = /^[A-Z]{2}$/.test(code) && code !== "XX" && code !== "T1" ? code : "PH";
  let name = typeof region === "object" && region?.countryName ? region.countryName : "";
  if (!name) {
    try {
      name = new Intl.DisplayNames(["en"], { type: "region" }).of(validCode) || validCode;
    } catch {
      name = validCode === "PH" ? "Philippines" : validCode;
    }
  }
  return {
    countryCode: validCode,
    countryName: name,
    city: typeof region === "object" ? region?.city : undefined,
  };
}

const keepAliveHttpsAgent = new https.Agent({ keepAlive: true, maxSockets: 48 });
const fastHttp = axios.create({
  httpsAgent: keepAliveHttpsAgent,
  headers: {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  },
});

const l1Cache = new NodeCache({ stdTTL: 1800, checkperiod: 120 });

// Quota-safe Deezer HTTP client (respects 50 req / 5s rolling window & retries code 4)
const deezerTimestamps: number[] = [];
let deezerInFlight = 0;

async function deezerGet(
  url: string,
  config: { params?: Record<string, any>; timeout?: number } = {}
): Promise<any> {
  for (let attempt = 0; attempt < 3; attempt++) {
    while (true) {
      const now = Date.now();
      while (deezerTimestamps.length > 0 && now - deezerTimestamps[0] > 5200) {
        deezerTimestamps.shift();
      }
      if (deezerTimestamps.length < 38 && deezerInFlight < 8) {
        deezerTimestamps.push(now);
        deezerInFlight++;
        break;
      }
      const waitMs =
        deezerTimestamps.length >= 38
          ? Math.max(100, 5250 - (now - deezerTimestamps[0]))
          : 70;
      await new Promise((r) => setTimeout(r, waitMs));
    }

    try {
      const res = await fastHttp.get(url, {
        params: config.params,
        timeout: config.timeout || 3500,
      });
      deezerInFlight = Math.max(0, deezerInFlight - 1);
      if (res.data?.error?.code === 4 && attempt < 2) {
        await new Promise((r) => setTimeout(r, 1100));
        continue;
      }
      return res;
    } catch (err) {
      deezerInFlight = Math.max(0, deezerInFlight - 1);
      if (attempt === 2) throw err;
      await new Promise((r) => setTimeout(r, 350));
    }
  }
  return { data: {} };
}

// Gentle concurrency guard for iTunes /search so Apple never rate-limits bursts
let itunesSearchActive = 0;
async function itunesSearchGet(params: Record<string, any>, timeout = 3800): Promise<any> {
  while (itunesSearchActive >= 4) {
    await new Promise((r) => setTimeout(r, 90));
  }
  itunesSearchActive++;
  try {
    return await fastHttp.get("https://itunes.apple.com/search", { params, timeout });
  } finally {
    itunesSearchActive = Math.max(0, itunesSearchActive - 1);
  }
}

const DEEZER_PLACEHOLDER_HASH = "d41d8cd98f00b204e9800998ecf8427e";

function isValidCoverUrl(url?: string): boolean {
  if (!url) return false;
  const u = url.trim();
  if (!u) return false;
  if (u.includes(DEEZER_PLACEHOLDER_HASH)) return false;
  if (u.includes("/cover//") || u.includes("/artist//")) return false;
  if (/\/(?:cover|artist)\/\d+x\d+/.test(u)) return false;
  return true;
}

export function normalizeItunesTrack(item: any): Song {
  const rawArt = String(item.artworkUrl100 || item.artworkUrl60 || item.artworkUrl30 || "").trim();
  const artwork = rawArt.replace(/\/\d+x\d+bb\.(jpg|png|webp)(\?.*)?$/i, "/600x600bb.$1$2");

  return {
    id: String(item.trackId || item.collectionId || Math.random().toString(36).substring(2)),
    title: item.trackName || item.collectionName || "Untitled",
    artist: item.artistName || "Unknown Artist",
    album: item.collectionName || "",
    coverUrl: artwork,
    audioUrl: item.previewUrl || "",
    duration: Math.round((item.trackTimeMillis || 0) / 1000),
    genre: item.primaryGenreName || "",
    source: "itunes",
    providerId: String(item.trackId || ""),
    playbackMode: "resolver",
    availability: "full",
    license: "",
    sourceUrl: item.trackViewUrl || "",
    lyrics: "",
    releaseDate: item.releaseDate || "",
  };
}

function normalizeDeezerTrack(dt: any, genre = ""): Song {
  const rawCover = dt.album?.cover_big || dt.album?.cover_xl || dt.album?.cover_medium || "";
  const coverUrl = isValidCoverUrl(rawCover) ? rawCover : "";
  return {
    id: `dz_${dt.id}`,
    title: String(dt.title || "").trim(),
    artist: String(dt.artist?.name || "").trim(),
    album: String(dt.album?.title || "").trim(),
    coverUrl,
    audioUrl: dt.preview || "",
    duration: Number(dt.duration || 0),
    genre,
    source: "deezer",
    providerId: String(dt.id),
    playbackMode: "resolver",
    availability: "full",
    license: "",
    sourceUrl: dt.link || "",
    lyrics: "",
  };
}

export interface SearchResult {
  songs: Song[];
  artists: Array<{
    id: string;
    name: string;
    imageUrl?: string;
    coverUrl?: string;
    genre?: string;
    nb_fan?: number;
    monthlyListeners?: number;
    listeners?: string;
  }>;
  albums: Array<{ id: string; title: string; artist: string; coverUrl?: string }>;
}

function decodeHtmlEntities(str: string): string {
  return (str || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;|&#x27;/gi, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .trim();
}

export function normalizeSongTitle(title: string): string {
  if (!title) return "";
  const cleaned = title
    .toLowerCase()
    .replace(
      /\s*[\(\[](?:feat\.?|featuring|ft\.?|with|remastered|remaster|live|mono|stereo|anniversary|deluxe|version|ver\.?|edit|bonus|original|ost|soundtrack|from\s+|radio|mix|collection|greatest hits|acoustic|explicit|clean).*?[\)\]]/gi,
      ""
    )
    .replace(/\s*[\(\[][^\)\]]*\b(?:ver\.?|version)\s*[\)\]]/gi, "")
    .replace(/\s*-\s*(?:single|ep|remastered.*|live.*|acoustic.*|version.*|edit.*)$/gi, "")
    .trim();
  const alphanumeric = cleaned.replace(/[\s\-_.,!?'"()[\]{}:;/\\~`@#$%^&*+=<>|’‘“”]/g, "");
  return alphanumeric || cleaned;
}

export function normalizeArtistKey(name?: string): string {
  if (!name) return "";
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[-_.'’`]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function compactArtistKey(name?: string): string {
  return normalizeArtistKey(name).replace(/\s+/g, "");
}

function isSingleArtistNameMatch(candidate: string, target: string): boolean {
  const cNorm = normalizeArtistKey(candidate);
  const tNorm = normalizeArtistKey(target);
  if (!cNorm || !tNorm) return false;
  if (cNorm === tNorm) return true;
  const cCompact = cNorm.replace(/\s+/g, "");
  const tCompact = tNorm.replace(/\s+/g, "");
  return cCompact.length >= 4 && cCompact === tCompact;
}

export function extractPrimaryArtistName(artistField?: string): string {
  if (!artistField) return "";
  const raw = artistField.trim();
  if (/^\S+&\S+$/.test(raw)) return raw;
  const parts = raw
    .split(/,\s*|\s+(?:&|\/|\+|\bfeat\b\.?|\bfeaturing\b|\bft\b\.?|\bwith\b|\bx\b|\band\b)\s+/i)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts[0] || raw;
}

export function isPrimaryArtistMatch(artistField?: string, targetName?: string): boolean {
  if (!artistField || !targetName) return false;
  return isSingleArtistNameMatch(extractPrimaryArtistName(artistField), targetName);
}

export function isStrictArtistMatch(
  artistField?: string,
  targetName?: string,
  trackTitle?: string
): boolean {
  if (!artistField || !targetName) return false;
  if (isSingleArtistNameMatch(artistField, targetName)) return true;

  const delimiterRegex =
    /,\s*|\s+(?:&|\/|\+|\bfeat\b\.?|\bfeaturing\b|\bft\b\.?|\bwith\b|\bx\b|\band\b)\s+/i;
  const parts = artistField
    .replace(/[\(\[\)\]]/g, " ")
    .split(delimiterRegex)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.some((p) => isSingleArtistNameMatch(p, targetName))) return true;

  if (trackTitle) {
    for (const match of trackTitle.matchAll(
      /[\(\[](?:feat\.?|featuring|ft\.?|with)\s+([^\)\]]+)[\)\]]/gi
    )) {
      if (
        match[1] &&
        match[1]
          .split(delimiterRegex)
          .some((p) => isSingleArtistNameMatch(p.trim(), targetName))
      ) {
        return true;
      }
    }
    const inlineFeat = trackTitle.match(/\b(?:feat\.?|featuring|ft\.?)\s+([^\(\[\)\]-]+)/i);
    if (
      inlineFeat?.[1] &&
      inlineFeat[1]
        .split(delimiterRegex)
        .some((p) => isSingleArtistNameMatch(p.trim(), targetName))
    ) {
      return true;
    }
  }
  return false;
}

const SPAM_KEYWORDS_REGEX =
  /\b(?:karaoke|tribute to|tribute band|made famous by|originally performed by|in the style of|soundalike|re-recorded|ringtone|backing track|minus one|8-bit|8 bit|chiptune|ukulele boys|piano bar|soundwaves|party tyme|sing king|zoom karaoke|charttraxx|amazing karaoke|vitamin string|rockabye baby|lullaby version|music box version|commentary|silent track|tiktok mashup|techno remix|dj remix|songs for kids|nursery rhymes|relaxing guitar|white noise|sleep music|deep version|boost version|upbeat version|chill version|bass boosted|ultra slowed|8d audio|8d version|parody|fan made|ai cover|ai version|bootleg|sound effect)\b/i;

const COVER_ALBUM_OR_ARTIST_REGEX =
  /\b(?:cover sessions?|acoustic covers?|piano chill|\d+s piano|boyce avenue|madilyn bailey|kurt hugo schneider|leroy sanchez|alex goot|tyler ward|sam tsui|anthem lights|first to eleven|our last night|piano tribute|guitar tribute)\b/i;

const COMPILATION_ALBUM_REGEX =
  /\b(?:soundtrack|original score|film score|game score|video game|original game soundtrack|from\s+gta\s*v?i?|original series|motion picture|ost\b|compilation|greatest hits|best of|very best|rhino hi-five|hi-five:|20th century masters|the essential|ultimate collection|definitive collection|platinum collection|the collection|hits collection|cover sessions|wedding songs|now that's what i call|various artists|workout|party hits|megamix|golden love songs|balik himig|\d+(?:th|st|nd|rd)\s+anniversary|anniversary edition|remastered\s+\d{4}|anthology|\bgold\b)\b/i;

const VARIANT_VERSION_REGEX =
  /\b(?:acoustic|stripped|demo|a cappella|acappella|live|remix|karaoke|instrumental|sped up|slowed|reverb|nightcore|8d audio|8d|deep version|boost version|upbeat version|chill version|piano version|dance version|club version|bass boosted|ultra slowed|reimagined|secret verse|parody|fan made|ai cover|voice memo|commentary|cover|female cover|male cover|piano cover|guitar cover|minus one|backing track|extended mix|club mix|radio edit|orchestral version|lullaby|music box|tiny desk|cozy cove|wish bus)\b|\([\w\s]+\bver\.?\)/i;

// Strict qualifier detector for alternate/non-official versions in track titles or albums
// Matches parenthetical/bracketed/hyphenated version markers without falsely rejecting original song titles like "Live Forever"
const NON_OFFICIAL_TITLE_QUALIFIER_REGEX =
  /(?:[\(\[]\s*(?:[^)\]]*\b(?:live|acoustic|stripped|demo|voice memo|commentary|karaoke|instrumental|sped up|slowed|reverb|nightcore|remix|rmx|cover|tribute|a cappella|acappella|8d|unplugged|piano ver(?:sion)?|orchestral|minus one|backing track|extended|club mix|radio edit|tiny desk|cozy cove|wish bus|session|long pond|lullaby|music box|parody|ai cover)\b[^)\]]*)[\)\]]|\s[-–—]\s*(?:live(?:\s+(?:at|in|from|version|session))?|acoustic(?:\s+version)?|stripped|demo|voice memo|commentary|karaoke|instrumental|sped up|slowed(?:\s*\+?\s*reverb)?|nightcore|remix|cover|unplugged|a cappella|extended|radio edit)\b)/i;

function isNonOfficialVariantTrack(title = "", album = ""): boolean {
  if (!title) return false;
  if (NON_OFFICIAL_TITLE_QUALIFIER_REGEX.test(title)) return true;
  if (
    /\b(?:karaoke|instrumental|sped up|slowed|nightcore|8d audio|voice memo|commentary|minus one|backing track|parody|ai cover|lullaby|music box|cozy cove|wish bus|tiny desk)\b/i.test(
      `${title} ${album}`
    )
  ) {
    return true;
  }
  if (
    /\b(?:live at|live from|live in|unplugged|acoustic sessions?|karaoke|tribute to|remix album|sped up|slowed)\b/i.test(
      album
    )
  ) {
    return true;
  }
  return false;
}

// Dynamic registry of verified regional Apple Music artistIds ("{CC}:{compactArtistKey}" -> artistId)
const officialRegionalArtistIds = new Map<string, number>();

function registerOfficialRegionalArtistId(
  countryCode: string,
  artistName?: string,
  artistId?: number | string
): void {
  const numId = Number(artistId || 0);
  if (!numId || numId <= 0 || !artistName) return;
  const primary = extractPrimaryArtistName(artistName);
  const cKey = compactArtistKey(primary);
  if (!cKey || cKey.length < 2) return;
  const mapKey = `${(countryCode || "PH").toUpperCase()}:${cKey}`;
  if (!officialRegionalArtistIds.has(mapKey)) {
    officialRegionalArtistIds.set(mapKey, numId);
  }
}

function isValidDeezerArtistPortrait(url?: string): boolean {
  return isValidCoverUrl(url);
}

function computeTrackReleaseQuality(song: Song): number {
  let score = 0;
  if (song.audioUrl) score += 50;
  if (song.coverUrl) score += 30;
  if (song.duration && song.duration >= 60) score += 20;
  if (song.source === "itunes") score += 15;

  const album = song.album || "";
  const title = song.title || "";
  if (VARIANT_VERSION_REGEX.test(title) || VARIANT_VERSION_REGEX.test(album)) {
    score -= 42;
  } else if (/-\s*single$/i.test(album)) {
    score += 12;
  } else if (/-\s*ep$/i.test(album)) {
    score += 4;
  } else if (album.length > 0 && !COMPILATION_ALBUM_REGEX.test(album)) {
    // Prefer full studio album (distinct album title) over single re-releases for 1:1 Search <-> Artist Profile parity
    score += normalizeSongTitle(album) === normalizeSongTitle(title) ? 14 : 26;
  }

  if (COMPILATION_ALBUM_REGEX.test(album)) score -= 45;
  if (COMPILATION_ALBUM_REGEX.test(title)) score -= 35;
  return score;
}

export function deduplicateAndRankSongs(
  rawSongs: Song[],
  query?: string,
  popularityMap?: Map<string, number>
): Song[] {
  if (!Array.isArray(rawSongs) || rawSongs.length === 0) return [];
  const cleanQuery = (query || "").trim().toLowerCase();
  const normQueryTitle = normalizeSongTitle(cleanQuery);
  const normQueryArtist = normalizeArtistKey(cleanQuery);
  const userAskedForSpamOrVariant =
    Boolean(cleanQuery) &&
    (SPAM_KEYWORDS_REGEX.test(cleanQuery) || VARIANT_VERSION_REGEX.test(cleanQuery));

  const queryTokens = cleanQuery
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  const canonicalMap = new Map<string, { song: Song; quality: number; firstIndex: number }>();

  const isSearchMode = Boolean(cleanQuery);
  const extractSearchVariantTag = (title: string): string => {
    const t = title.toLowerCase();
    if (/\b(?:cozy cove|wish bus|tiny desk|long pond)\b/.test(t)) return "::session";
    if (/\b(?:remix|rmx)\b/.test(t)) return "::remix";
    if (/\b(?:acoustic|unplugged)\b/.test(t)) return "::acoustic";
    if (/\bstripped\b/.test(t)) return "::stripped";
    if (/[\(\[]\s*[^)\]]*\blive\b[^)\]]*[\)\]]|\s[-–—]\s*live\b/.test(t)) return "::live";
    return "";
  };

  rawSongs.forEach((song, idx) => {
    if (!song?.title || !song?.artist) return;
    const combinedMeta = `${song.title} ${song.artist} ${song.album || ""} ${song.genre || ""}`;
    if (!userAskedForSpamOrVariant && SPAM_KEYWORDS_REGEX.test(combinedMeta)) return;
    if (!userAskedForSpamOrVariant && /children's music/i.test(song.genre || "")) return;
    // In Home/Feed curation (!isSearchMode), hide non-official variants so charts stay pure studio tracks.
    // In Search (isSearchMode), ONLY block spam — keep legitimate official Acoustic, Stripped, Live,
    // Cozy Cove, Wish Bus, and Remix tracks (ranked cleanly below the #1 studio original via quality score!).
    if (!isSearchMode && !userAskedForSpamOrVariant && isNonOfficialVariantTrack(song.title, song.album || "")) {
      return;
    }

    const normTitle = normalizeSongTitle(song.title);
    if (!normTitle) return;
    const primaryKey =
      compactArtistKey(extractPrimaryArtistName(song.artist)) || compactArtistKey(song.artist);
    const variantTag = isSearchMode ? extractSearchVariantTag(song.title) : "";
    const dedupeKey = `${normTitle}::${primaryKey}${variantTag}`;

    const quality = computeTrackReleaseQuality(song);
    const existing = canonicalMap.get(dedupeKey);
    if (!existing) {
      canonicalMap.set(dedupeKey, { song, quality, firstIndex: idx });
    } else if (quality > existing.quality) {
      const mergedSong = !song.coverUrl && existing.song.coverUrl
        ? { ...song, coverUrl: existing.song.coverUrl }
        : song;
      canonicalMap.set(dedupeKey, { song: mergedSong, quality, firstIndex: existing.firstIndex });
    } else if (!existing.song.coverUrl && song.coverUrl) {
      canonicalMap.set(dedupeKey, {
        ...existing,
        song: { ...existing.song, coverUrl: song.coverUrl },
      });
    }
  });

  const uniqueEntries = Array.from(canonicalMap.values());
  if (!cleanQuery) {
    return uniqueEntries.sort((a, b) => a.firstIndex - b.firstIndex).map((e) => e.song);
  }

  const primaryHits = uniqueEntries.filter((e) => isPrimaryArtistMatch(e.song.artist, cleanQuery));
  const isLikelyArtistQuery =
    primaryHits.length >= 8 && primaryHits.some((e) => e.firstIndex < 5);

  const scored = uniqueEntries.map((entry) => {
    const s = entry.song;
    const titleLower = s.title.toLowerCase().trim();
    const artistLower = s.artist.toLowerCase().trim();
    const normTitle = normalizeSongTitle(s.title);
    const exactTitle = normQueryTitle && normTitle === normQueryTitle;
    const exactArtist = isStrictArtistMatch(s.artist, cleanQuery, s.title);
    const primaryArtistExact = isPrimaryArtistMatch(s.artist, cleanQuery);
    const titleStartsWith =
      titleLower.startsWith(cleanQuery) ||
      (normQueryTitle.length >= 3 && normTitle.startsWith(normQueryTitle));
    const titleContainsPhrase =
      titleLower.includes(cleanQuery) ||
      (normQueryTitle.length >= 4 && normTitle.includes(normQueryTitle));
    const artistContainsPhrase =
      artistLower.includes(cleanQuery) ||
      (normQueryArtist.length >= 3 && normalizeArtistKey(s.artist).includes(normQueryArtist));

    const combinedText = `${normalizeArtistKey(s.title)} ${normalizeArtistKey(s.artist)}`;
    const normTitleWords = normalizeArtistKey(s.title);
    let matchedTokens = 0;
    let titleMatchedTokens = 0;
    for (const tok of queryTokens) {
      if (combinedText.includes(tok)) matchedTokens++;
      if (normTitleWords.includes(tok)) titleMatchedTokens++;
    }
    const allTokensMatch = queryTokens.length > 0 && matchedTokens === queryTokens.length;
    const allTokensInTitle = queryTokens.length > 0 && titleMatchedTokens === queryTokens.length;

    const isVariant =
      (isSearchMode && Boolean(extractSearchVariantTag(s.title))) ||
      VARIANT_VERSION_REGEX.test(s.title);
    let relevance = 0;
    if (exactTitle && primaryArtistExact) relevance = isVariant ? 3100 : 3500;
    else if (primaryArtistExact && isLikelyArtistQuery) relevance = isVariant ? 2650 : 2950;
    else if (exactTitle) relevance = isVariant ? 2250 : 2600;
    else if (primaryArtistExact) relevance = 2200;
    else if (exactArtist) relevance = 1800;
    else if (titleStartsWith && allTokensInTitle) relevance = isVariant ? 1400 : 1600;
    else if (titleContainsPhrase || allTokensInTitle) relevance = 1350;
    else if (allTokensMatch) relevance = 1100;
    else if (artistContainsPhrase) relevance = 900;
    else if (queryTokens.length > 1 && matchedTokens > 0)
      relevance = Math.round((matchedTokens / queryTokens.length) * 450);
    else if (matchedTokens > 0) relevance = 400;

    const positionBonus = Math.max(0, 120 - entry.firstIndex * 2);
    // Prioritize SPECIFIC SONG popularity (Deezer track rank) strongly (+240) and keep generic artist
    // fan count as a gentle tie-breaker (+45) so an iconic #1 song like "I'll Be — Edwin McCain"
    // ALWAYS beats another famous artist's soundtrack track (e.g. Celine Dion's "Love Again Soundtrack")!
    const popTrackKey = `${normTitle}::${compactArtistKey(extractPrimaryArtistName(s.artist)) || compactArtistKey(s.artist)}`;
    const popArtistKey = `art::${compactArtistKey(extractPrimaryArtistName(s.artist)) || compactArtistKey(s.artist)}`;
    const trackPop = popularityMap?.get(popTrackKey) || 0;
    const artistPop =
      popularityMap?.get(popArtistKey) ||
      l1Cache.get<number>(`artist_fans_v5_${compactArtistKey(extractPrimaryArtistName(s.artist))}`) ||
      0;
    const popScore =
      (trackPop > 0 ? Math.min(240, Math.round((trackPop / 1000000) * 240)) : 0) +
      (artistPop > 0 ? Math.min(45, Math.round(Math.log10(Math.max(10, artistPop)) * 7)) : 0);

    // Push cover-session / piano-chill / soundtrack / compilation versions cleanly to the bottom
    // unless the user explicitly searched for that cover artist or soundtrack!
    const metaForCoverCheck = `${s.artist} ${s.album || ""} ${s.title}`;
    const isCoverOrSoundtrack =
      !userAskedForSpamOrVariant &&
      !COVER_ALBUM_OR_ARTIST_REGEX.test(cleanQuery) &&
      !COMPILATION_ALBUM_REGEX.test(cleanQuery) &&
      (COVER_ALBUM_OR_ARTIST_REGEX.test(metaForCoverCheck) ||
        COMPILATION_ALBUM_REGEX.test(s.album || ""));
    const coverDemotion = isCoverOrSoundtrack ? -280 : 0;

    const totalScore =
      relevance +
      positionBonus +
      popScore +
      coverDemotion +
      Math.max(-45, Math.min(40, entry.quality));

    return { song: s, relevance, matchedTokens, totalScore, firstIndex: entry.firstIndex };
  });

  const strongMatchCount = scored.filter((x) => x.relevance >= 1100).length;
  return scored
    .filter((x) => {
      if (strongMatchCount >= 5 && queryTokens.length >= 2) {
        if (x.relevance < 850 && x.matchedTokens < Math.min(2, queryTokens.length)) return false;
      }
      return x.relevance > 0 || strongMatchCount === 0;
    })
    .sort((a, b) => (b.totalScore !== a.totalScore ? b.totalScore - a.totalScore : a.firstIndex - b.firstIndex))
    .map((x) => x.song);
}

export async function resolveArtistImage(
  artistName: string,
  countryCode = "PH",
  sampleSongTitle?: string
): Promise<string> {
  const cleanName = (artistName || "").trim();
  if (!cleanName) return "";
  const cc = (countryCode || "PH").toUpperCase();
  const compact = compactArtistKey(cleanName) || cleanName.toLowerCase();
  const officialKey = `artist_official_img_v5_${cc}_${compact}`;

  // 1. Check unified official portrait cache & already-resolved ArtistProfile cache (0ms 1:1 parity!)
  const memPortrait = l1Cache.get<string>(officialKey);
  if (memPortrait !== undefined && memPortrait !== "") return memPortrait;

  const memProfile = l1Cache.get<any>(`artist_v12:${cc}:${compact}`);
  if (memProfile?.coverUrl && isValidCoverUrl(memProfile.coverUrl)) {
    l1Cache.set(officialKey, memProfile.coverUrl, 86400);
    return memProfile.coverUrl;
  }

  try {
    const dbProfile = await db.query.artistCache.findFirst({
      where: eq(artistCache.nameKey, `artist_v12:${cc}:${compact}`),
    });
    const info = dbProfile?.artistInfo as any;
    if (info?.coverUrl && isValidCoverUrl(info.coverUrl)) {
      l1Cache.set(officialKey, info.coverUrl, 86400);
      return info.coverUrl;
    }
  } catch {}

  try {
    const deezerRes = await deezerGet("https://api.deezer.com/search/artist", {
      params: { q: cleanName, limit: 8 },
      timeout: 3000,
    }).catch(() => null);

    const dzList: any[] = deezerRes?.data?.data || [];
    const exactMatches = dzList
      .filter((a) => isSingleArtistNameMatch(a.name || "", cleanName))
      .sort((a, b) => (b.nb_fan || 0) - (a.nb_fan || 0))
      .slice(0, 2);

    // Fast path for unambiguous major artists (>= 25K Deezer fans & no competing homonym profile):
    // Saves Apple iTunes /search quota while keeping full cross-catalog homonym verification for indie/emerging artists (e.g. SHEAN, Nicole)
    const topDz = exactMatches[0];
    const secondDz = exactMatches[1];
    const topDzImg = topDz?.picture_xl || topDz?.picture_big || topDz?.picture_medium;
    if (
      topDz &&
      isValidDeezerArtistPortrait(topDzImg) &&
      (topDz.nb_fan || 0) >= 25000 &&
      (!secondDz || (secondDz.nb_fan || 0) < (topDz.nb_fan || 0) * 0.15)
    ) {
      l1Cache.set(`artist_fans_v5_${compact}`, topDz.nb_fan, 3600);
      l1Cache.set(officialKey, topDzImg, 86400);
      return topDzImg;
    }

    const itunesRes = await itunesSearchGet(
      { term: cleanName, country: cc, media: "music", entity: "song", limit: 18 },
      3200
    ).catch(() => null);

    const itunesRaw: any[] = itunesRes?.data?.results || [];
    const primaryItunesTracks = itunesRaw.filter((r) => {
      if (!r?.trackName || !isPrimaryArtistMatch(r.artistName || "", cleanName)) return false;
      const meta = `${r.trackName} ${r.collectionName || ""} ${r.artistName || ""}`;
      if (SPAM_KEYWORDS_REGEX.test(meta) || COMPILATION_ALBUM_REGEX.test(r.collectionName || "")) {
        return false;
      }
      if (/\btoy story\b/i.test(meta)) return false;
      return true;
    });

    // Lock to the #1 regional Apple artistId among primary matches so homonyms don't mix
    const knownAid = officialRegionalArtistIds.get(`${cc}:${compact}`);
    const dominantAid = knownAid || Number(primaryItunesTracks[0]?.artistId || 0);
    const appleTitles = new Set<string>();
    for (const r of primaryItunesTracks) {
      if (dominantAid && Number(r.artistId) !== dominantAid) continue;
      const nt = normalizeSongTitle(r.trackName || "");
      if (nt) appleTitles.add(nt);
    }
    const normSample = sampleSongTitle ? normalizeSongTitle(sampleSongTitle) : "";
    if (normSample) appleTitles.add(normSample);

    // 2. Verify Deezer portrait candidate against canonical regional songs (prevents foreign homonym photos!)
    for (const candidate of exactMatches) {
      const img = candidate?.picture_xl || candidate?.picture_big || candidate?.picture_medium;
      if (!isValidDeezerArtistPortrait(img) || !candidate?.id) continue;

      if (appleTitles.size === 0) {
        if (typeof candidate.nb_fan === "number") {
          l1Cache.set(`artist_fans_v5_${compact}`, candidate.nb_fan, 3600);
        }
        l1Cache.set(officialKey, img, 86400);
        return img;
      }

      const dzTopRes = await deezerGet(`https://api.deezer.com/artist/${candidate.id}/top`, {
        params: { limit: 25 },
        timeout: 2600,
      }).catch(() => null);
      const dzTracks: any[] = dzTopRes?.data?.data || [];
      const dzNormTitles = dzTracks
        .map((t) => normalizeSongTitle(t?.title || ""))
        .filter(Boolean);

      let overlap = 0;
      for (const dt of dzNormTitles) {
        if (appleTitles.has(dt)) overlap++;
      }
      const ratio = dzNormTitles.length > 0 ? overlap / dzNormTitles.length : 0;
      const nbAlbum = Number(candidate?.nb_album || 0);
      const smallCatalogConsistent =
        appleTitles.size <= 2 &&
        overlap >= 1 &&
        dzNormTitles.length <= 2 &&
        ratio >= 0.65 &&
        nbAlbum <= appleTitles.size + 2;
      const sampleMatched = Boolean(
        normSample &&
          dzNormTitles.includes(normSample) &&
          ((dzNormTitles.length <= 3 && nbAlbum <= appleTitles.size + 3) || ratio >= 0.22)
      );
      const verifiedSame =
        sampleMatched || (overlap >= 2 && ratio >= 0.22) || smallCatalogConsistent;

      if (verifiedSame) {
        if (typeof candidate.nb_fan === "number") {
          l1Cache.set(`artist_fans_v5_${compact}`, candidate.nb_fan, 3600);
        }
        l1Cache.set(officialKey, img, 86400);
        return img;
      }
    }

    // 3. Canonical primary release cover fallback (for 1-song indie artists without a separate Deezer profile, e.g. SHEAN / nicole)
    const canonicalTrack =
      primaryItunesTracks.find((r) => !dominantAid || Number(r.artistId) === dominantAid) ||
      itunesRaw.find(
        (r) =>
          isStrictArtistMatch(r.artistName, cleanName, r.trackName) &&
          !COMPILATION_ALBUM_REGEX.test(r.collectionName || "") &&
          !/\btoy story\b/i.test(`${r.trackName} ${r.collectionName || ""}`)
      );

    if (canonicalTrack?.artworkUrl100) {
      const img = canonicalTrack.artworkUrl100
        .replace("100x100bb.jpg", "600x600bb.jpg")
        .replace("100x100bb.png", "600x600bb.png");
      l1Cache.set(officialKey, img, 86400);
      return img;
    }
  } catch {}

  return "";
}

export async function resolveManyArtistPortraits(
  names: string[],
  regionInput?: Partial<RegionInfo> | string
): Promise<Record<string, string>> {
  const region = normalizeRegion(regionInput);
  const cc = region.countryCode;
  const uniqueNames = Array.from(
    new Set(
      (names || [])
        .map((n) => extractPrimaryArtistName(String(n || "").trim()))
        .filter((n) => n.length >= 1)
    )
  ).slice(0, 40);

  const out: Record<string, string> = {};
  const batchSize = 6;
  for (let i = 0; i < uniqueNames.length; i += batchSize) {
    const batch = uniqueNames.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (name) => {
        const img = await resolveArtistImage(name, cc);
        if (img) {
          out[name] = img;
          out[name.toLowerCase()] = img;
        }
      })
    );
  }
  return out;
}

export async function getDynamicArtistFans(artistName: string): Promise<number> {
  const cleanName = (artistName || "").trim();
  if (!cleanName) return 0;
  const compact = compactArtistKey(cleanName) || cleanName.toLowerCase();
  const cacheKey = `artist_fans_v5_${compact}`;
  const cached = l1Cache.get<number>(cacheKey);
  if (typeof cached === "number") return cached;

  try {
    const res = await deezerGet("https://api.deezer.com/search/artist", {
      params: { q: cleanName, limit: 10 },
      timeout: 3200,
    });
    const list: any[] = res.data?.data || [];
    const exact = list.filter((a) => isSingleArtistNameMatch(a.name || "", cleanName));
    const best = exact.sort((a, b) => (b.nb_fan || 0) - (a.nb_fan || 0))[0] || list[0];
    const fans = Number(best?.nb_fan || 0);
    const img = best?.picture_xl || best?.picture_big || best?.picture_medium;
    if (isValidDeezerArtistPortrait(img)) {
      l1Cache.set(`artist_img_v4_${compact}`, img, 86400);
    }
    l1Cache.set(cacheKey, fans, 3600);
    return fans;
  } catch {
    return 0;
  }
}

export function computeArtistMonthlyListeners(
  _artistName: string,
  fans = 0
): { monthlyListeners: number; listenersFormatted: string } {
  // 100% real live Deezer nb_fan count — zero synthetic multipliers or fake fallbacks
  const realCount = Math.round(Number(fans) || 0);
  if (realCount <= 0) {
    return { monthlyListeners: 0, listenersFormatted: "" };
  }

  const listenersFormatted =
    realCount >= 1000000
      ? `${(realCount / 1000000).toFixed(1)}M listeners`
      : realCount >= 1000
        ? `${Math.round(realCount / 1000)}K listeners`
        : `${realCount} listeners`;

  return { monthlyListeners: realCount, listenersFormatted };
}

export async function searchItunes(
  term: string,
  limit = 50,
  countryCode = "PH"
): Promise<Song[]> {
  const cleanTerm = (term || "").trim();
  if (!cleanTerm) return [];
  const cc = (countryCode || "PH").toUpperCase();
  const cacheKey = `search_itunes_v6_${cc}_${cleanTerm.toLowerCase()}_${limit}`;
  const cached = l1Cache.get<Song[]>(cacheKey);
  if (cached) return cached;

  const rawLimit = Math.min(100, Math.max(60, limit * 2));
  try {
    const [storeRes, dzRes] = await Promise.all([
      itunesSearchGet(
        { term: cleanTerm, country: cc, media: "music", entity: "song", limit: rawLimit },
        4000
      ).catch(() => ({ data: { results: [] } })),
      deezerGet("https://api.deezer.com/search", {
        params: { q: cleanTerm, limit: Math.min(90, rawLimit) },
        timeout: 3500,
      }).catch(() => ({ data: { data: [] } })),
    ]);

    const normalized: Song[] = [];
    const seenIds = new Set<string>();

    for (const item of storeRes.data?.results || []) {
      const tid = String(item.trackId || "");
      if (tid && seenIds.has(tid)) continue;
      if (tid) seenIds.add(tid);
      normalized.push(normalizeItunesTrack(item));
    }

    for (const dt of dzRes.data?.data || []) {
      if (!dt?.id || !dt?.title) continue;
      normalized.push(normalizeDeezerTrack(dt));
    }

    const ranked = deduplicateAndRankSongs(normalized, cleanTerm).slice(0, limit);
    if (ranked.length > 0) l1Cache.set(cacheKey, ranked, 600);
    return ranked;
  } catch {
    return [];
  }
}

export async function getDbCategories() {
  const cached = l1Cache.get<any[]>("db_categories_all");
  if (cached) return cached;
  try {
    const list = await db.query.categories.findMany({ orderBy: [asc(categories.order)] });
    if (list.length > 0) l1Cache.set("db_categories_all", list, 600);
    return list;
  } catch {
    return [];
  }
}

const BAD_CATEGORY_META_REGEX =
  /\b(?:kids|children|nursery|lullaby|baby|toddler|karaoke|tribute|orgel|music box|instrumental version|cover version|various artists|compilation|greatest hits|best of|golden love|acoustic hits|mga kantang|opm love songs|tagalog love songs|pinoy love songs|love songs collection|nonstop|non-stop|megamix|oldies|toy story|relaxing guitar|sleep music|white noise|unsplash\.com)\b/i;

const inFlightDynamicCategories = new Map<string, Promise<any[]>>();

function resolveSpecializedCategoryQuery(
  clean: string,
  categoryName: string,
  region: RegionInfo
): { query: string; useRegionalItunes: boolean } {
  const cc = region.countryCode;
  if (clean === "alternative") {
    return {
      query: cc === "PH" ? "OPM Alternative Indie Rock" : `Alternative Rock Hits ${region.countryName}`,
      useRegionalItunes: cc === "PH",
    };
  }
  if (clean.includes("film")) {
    return { query: "Movie Pop Hit Songs", useRegionalItunes: false };
  }
  if (clean === "sing") {
    return {
      query: cc === "PH" ? "OPM Pop Ballad Hits" : "Pop Ballad Anthems",
      useRegionalItunes: cc === "PH",
    };
  }
  if (clean.includes("live")) {
    return {
      query: cc === "PH" ? "OPM Band Hits" : "Arena Pop Rock Hits",
      useRegionalItunes: cc === "PH",
    };
  }
  if (clean === "love") {
    return {
      query: cc === "PH" ? "TJ Monterde Moira Cup of Joe OPM" : "Romantic Pop Ballad Hits",
      useRegionalItunes: cc === "PH",
    };
  }
  if (clean === "acoustic covers") {
    return {
      query: cc === "PH" ? "OPM Acoustic Session" : "Unplugged Acoustic Pop",
      useRegionalItunes: cc === "PH",
    };
  }
  if (clean.includes("chill") || clean.includes("acoustic")) {
    return {
      query: cc === "PH" ? "OPM Indie Acoustic" : "Indie Acoustic Chill",
      useRegionalItunes: cc === "PH",
    };
  }
  if (clean.includes("jazz")) {
    return { query: "Modern Vocal Jazz Soul", useRegionalItunes: false };
  }
  if (clean.includes("workout")) {
    return { query: "Workout Hype Pop Hip Hop", useRegionalItunes: false };
  }
  if (clean === "country") {
    return { query: "Modern Country Top Hits", useRegionalItunes: false };
  }
  if (clean === "latin") {
    return { query: "Latin Pop Reggaeton Hits", useRegionalItunes: false };
  }
  if (clean === "classical") {
    return { query: "Classical Piano Orchestra", useRegionalItunes: false };
  }
  if (clean.includes("reggae") || clean.includes("dancehall")) {
    return { query: "Reggae Dancehall Hits", useRegionalItunes: false };
  }
  if (clean === "metal") {
    return { query: "Modern Metal Rock Hits", useRegionalItunes: false };
  }
  if (clean.includes("anime")) {
    return { query: "J-Pop Anime Opening Hits", useRegionalItunes: false };
  }
  if (clean.includes("gospel") || clean.includes("christian")) {
    return { query: "Modern Worship Christian Hits", useRegionalItunes: false };
  }
  if (clean.includes("lo-fi")) {
    return { query: "Lofi Chillhop Beats", useRegionalItunes: false };
  }
  if (clean.includes("throwback")) {
    return { query: "2000s Pop R&B Hits", useRegionalItunes: false };
  }
  return { query: `${categoryName} Hits`, useRegionalItunes: false };
}

async function resolveCategoryBasePool(
  categoryName: string,
  region: RegionInfo,
  shared?: {
    feed?: any;
    chartBundle?: {
      dailyStreaming: Song[];
      weeklyStreaming: Song[];
      appleOfficialStreaming: Song[];
    };
  }
): Promise<Song[]> {
  const cc = region.countryCode;
  const clean = (categoryName || "").toLowerCase().trim();
  const rawPoolKey = `cat_raw_pool_v8_${cc}_${clean}`;
  const cachedPool = l1Cache.get<Song[]>(rawPoolKey);
  if (cachedPool && cachedPool.length >= 20) return cachedPool;

  const isLocalHitsSlot =
    /pilipino/i.test(clean) ||
    clean === "opm" ||
    clean === `${region.countryName.toLowerCase()} hits`;

  const feed = shared?.feed || (await getHomeFeed(false, region).catch(() => null));
  const mixes: any[] = Array.isArray(feed?.mixes) ? feed.mixes : [];
  const findMixSongs = (slugPart: string): Song[] => {
    const found = mixes.find((m: any) => String(m?.id || "").includes(slugPart));
    return Array.isArray(found?.songs) ? found.songs : [];
  };

  let pool: Song[] = [];

  if (clean.includes("radio")) {
    const chartBundle = shared?.chartBundle || (await fetchCountryStreamingCharts(region));
    pool = curateCleanTrackList(
      [...(chartBundle.appleOfficialStreaming || []), ...(feed?.popular || [])],
      2,
      65
    );
  } else if (clean === "charts") {
    const chartBundle = shared?.chartBundle || (await fetchCountryStreamingCharts(region));
    pool = curateCleanTrackList(
      [
        ...(chartBundle.dailyStreaming || []),
        ...(chartBundle.weeklyStreaming || []),
        ...(feed?.popular || []),
      ],
      2,
      65
    );
  } else if (isLocalHitsSlot) {
    pool = curateCleanTrackList(
      [...findMixSongs("opm"), ...(feed?.popular || [])],
      3,
      65
    );
  } else if (clean === "pop") {
    pool = curateCleanTrackList([...findMixSongs("pop"), ...(feed?.popular || [])], 3, 60);
  } else if (clean.includes("indie")) {
    pool = curateCleanTrackList(findMixSongs("indie"), 3, 60);
  } else if (clean === "r&b" || clean.includes("r&b")) {
    pool = curateCleanTrackList(findMixSongs("rnb-soul"), 3, 60);
  } else if (clean.includes("hip-hop") || clean.includes("rap")) {
    pool = curateCleanTrackList(findMixSongs("hip-hop"), 3, 60);
  } else if (clean.includes("k-pop")) {
    pool = curateCleanTrackList(findMixSongs("k-pop"), 3, 60);
  } else if (clean === "rock") {
    pool = curateCleanTrackList(findMixSongs("rock"), 3, 60);
  } else if ((clean.includes("edm") || clean.includes("dance")) && !clean.includes("dancehall")) {
    pool = curateCleanTrackList(findMixSongs("dance"), 3, 60);
  } else if (clean.includes("spatial")) {
    pool = curateCleanTrackList(
      [...(feed?.new_releases || []), ...(feed?.popular || [])],
      2,
      60
    );
  } else if (clean === "party") {
    pool = curateCleanTrackList(
      [...findMixSongs("dance"), ...findMixSongs("pop").slice(0, 25), ...findMixSongs("hip-hop").slice(0, 20)],
      2,
      60
    );
  } else {
    const { query, useRegionalItunes } = resolveSpecializedCategoryQuery(clean, categoryName, region);
    const [itRes, dzRes] = await Promise.all([
      useRegionalItunes
        ? itunesSearchGet(
            { term: query, country: cc, media: "music", entity: "song", limit: 65 },
            3800
          ).catch(() => ({ data: { results: [] } }))
        : Promise.resolve({ data: { results: [] } }),
      deezerGet("https://api.deezer.com/search", {
        params: { q: query, limit: 70 },
        timeout: 3500,
      }).catch(() => ({ data: { data: [] } })),
    ]);

    const rawSongs: Song[] = [];
    for (const item of itRes?.data?.results || []) {
      const meta = `${item?.trackName || ""} ${item?.collectionName || ""} ${item?.artistName || ""} ${item?.primaryGenreName || ""}`;
      if (BAD_CATEGORY_META_REGEX.test(meta) || COMPILATION_ALBUM_REGEX.test(meta)) continue;
      rawSongs.push({ ...normalizeItunesTrack(item), genre: categoryName });
    }
    for (const dt of dzRes?.data?.data || []) {
      if (!dt?.id || !dt?.title) continue;
      const meta = `${dt.title || ""} ${dt.album?.title || ""} ${dt.artist?.name || ""}`;
      if (BAD_CATEGORY_META_REGEX.test(meta) || COMPILATION_ALBUM_REGEX.test(meta)) continue;
      const portrait = dt.artist?.picture_xl || dt.artist?.picture_big || dt.artist?.picture_medium;
      if (dt.artist?.name && isValidDeezerArtistPortrait(portrait)) {
        l1Cache.set(`artist_img_v4_${compactArtistKey(dt.artist.name)}`, portrait, 86400);
      }
      rawSongs.push({ ...normalizeDeezerTrack(dt), genre: categoryName });
    }

    if (rawSongs.length < 15 && !useRegionalItunes) {
      const fallbackIt = await itunesSearchGet(
        { term: query, country: cc, media: "music", entity: "song", limit: 50 },
        3600
      ).catch(() => ({ data: { results: [] } }));
      for (const item of fallbackIt?.data?.results || []) {
        const meta = `${item?.trackName || ""} ${item?.collectionName || ""} ${item?.artistName || ""}`;
        if (BAD_CATEGORY_META_REGEX.test(meta) || COMPILATION_ALBUM_REGEX.test(meta)) continue;
        rawSongs.push({ ...normalizeItunesTrack(item), genre: categoryName });
      }
    }

    pool = curateCleanTrackList(deduplicateAndRankSongs(rawSongs, query), 3, 60);
  }

  const cleanedPool = pool.filter(
    (s) =>
      s?.title &&
      s?.artist &&
      !BAD_CATEGORY_META_REGEX.test(`${s.title} ${s.album || ""} ${s.artist} ${s.coverUrl || ""}`)
  );

  if (cleanedPool.length > 0) {
    l1Cache.set(rawPoolKey, cleanedPool, 1800);
  }
  return cleanedPool;
}

function pinLeadArtistSongFirst(pool: Song[], leadArtist?: string, leadSongId?: string): Song[] {
  if (!pool.length || !leadArtist) return pool;
  const targetKey = compactArtistKey(leadArtist);
  if (!targetKey) return pool;

  const exactIdx = leadSongId ? pool.findIndex((s) => s.id === leadSongId) : -1;
  const artistIdx =
    exactIdx >= 0
      ? exactIdx
      : pool.findIndex((s) => compactArtistKey(extractPrimaryArtistName(s.artist)) === targetKey);

  if (artistIdx <= 0) return pool;
  const chosen = pool[artistIdx];
  return [chosen, ...pool.slice(0, artistIdx), ...pool.slice(artistIdx + 1)];
}

async function buildDynamicCategoriesFresh(region: RegionInfo): Promise<any[]> {
  const cc = region.countryCode;
  const baseList = await getDbCategories();
  if (baseList.length === 0) return [];

  const [feed, chartBundle, topArtists] = await Promise.all([
    getHomeFeed(false, region).catch(() => null),
    fetchCountryStreamingCharts(region).catch(() => ({
      dailyStreaming: [] as Song[],
      weeklyStreaming: [] as Song[],
      appleOfficialStreaming: [] as Song[],
      recentStoreTracks: [] as Song[],
      rawArtistsRanking: [] as Array<{ name: string; hits: number }>,
    })),
    getTopArtists(false, region).catch(() => [] as any[]),
  ]);

  const topArtistKeySet = new Set(
    (Array.isArray(topArtists) ? topArtists : [])
      .map((a: any) => compactArtistKey(a?.name))
      .filter(Boolean)
  );

  const preparedItems = baseList.map((cat) => {
    const isOPMSlot = /pilipino/i.test(cat.name || "");
    const displayName = isOPMSlot && cc !== "PH" ? `${region.countryName} Hits` : cat.name;
    const displayDesc =
      isOPMSlot && cc !== "PH"
        ? `Chartbusters and local favorites in ${region.countryName}`
        : cat.description;
    return { cat, displayName, displayDesc };
  });

  // Resolve all 30 category song pools in smooth waves of 6
  const categoryPools: Song[][] = [];
  for (let i = 0; i < preparedItems.length; i += 6) {
    const batch = preparedItems.slice(i, i + 6);
    const batchPools = await Promise.all(
      batch.map((item) =>
        resolveCategoryBasePool(item.displayName, region, { feed, chartBundle })
      )
    );
    categoryPools.push(...batchPools);
  }

  // Pre-warm candidate lead artist portraits in parallel waves of 8 (prioritizing established popular artists!)
  const prewarmPairs: Array<{ artist: string; title: string }> = [];
  const seenPrewarmKeys = new Set<string>();
  for (const pool of categoryPools) {
    const prioritized = [
      ...pool.filter((s) => {
        const k = compactArtistKey(extractPrimaryArtistName(s.artist));
        const fans = l1Cache.get<number>(`artist_fans_v5_${k}`) || 0;
        return topArtistKeySet.has(k) || fans >= 1500;
      }),
      ...pool,
    ];
    let added = 0;
    for (const s of prioritized) {
      const primary = extractPrimaryArtistName(s.artist).trim();
      const pKey = compactArtistKey(primary);
      if (!primary || pKey.length < 2 || seenPrewarmKeys.has(pKey)) continue;
      seenPrewarmKeys.add(pKey);
      prewarmPairs.push({ artist: primary, title: s.title });
      added++;
      if (added >= 3) break;
    }
  }
  for (let i = 0; i < prewarmPairs.length; i += 8) {
    await Promise.all(
      prewarmPairs
        .slice(i, i + 8)
        .map((p) => resolveArtistImage(p.artist, cc, p.title).catch(() => ""))
    );
  }

  const usedLeadArtists = new Set<string>();
  const usedCovers = new Set<string>();
  const adapted: any[] = [];

  for (let idx = 0; idx < preparedItems.length; idx++) {
    const { cat, displayName, displayDesc } = preparedItems[idx];
    const pool = categoryPools[idx] || [];

    let chosenSong: Song | null = null;
    let chosenArtist = "";
    let chosenCover = "";

    // Rank unused popular/established artists in this category FIRST, then unused emerging artists, then fallback
    const unusedPopular = pool.filter((s) => {
      const pKey = compactArtistKey(extractPrimaryArtistName(s.artist));
      if (pKey.length < 2 || usedLeadArtists.has(pKey)) return false;
      const fans = l1Cache.get<number>(`artist_fans_v5_${pKey}`) || 0;
      return topArtistKeySet.has(pKey) || fans >= 1500;
    });
    const unusedOther = pool.filter((s) => {
      const pKey = compactArtistKey(extractPrimaryArtistName(s.artist));
      if (pKey.length < 2 || usedLeadArtists.has(pKey)) return false;
      const fans = l1Cache.get<number>(`artist_fans_v5_${pKey}`) || 0;
      return !topArtistKeySet.has(pKey) && fans < 1500;
    });
    const candidateSongs = [...unusedPopular, ...unusedOther, ...pool];

    // Pass 1: Prefer real official artist portraits; Pass 2: Allow clean 600x600 official single art if needed
    for (const allowTrackArtFallback of [false, true]) {
      if (chosenCover) break;
      for (const candidate of candidateSongs.slice(0, 14)) {
        const primary = extractPrimaryArtistName(candidate.artist).trim();
        const pKey = compactArtistKey(primary);
        if (!primary || !pKey) continue;

        const portrait = await resolveArtistImage(primary, cc, candidate.title).catch(() => "");
        const isRealPortrait = Boolean(
          portrait &&
            !portrait.includes("mzstatic.com") &&
            !usedCovers.has(portrait) &&
            !BAD_CATEGORY_META_REGEX.test(portrait)
        );
        if (isRealPortrait) {
          chosenSong = candidate;
          chosenArtist = primary;
          chosenCover = portrait;
          usedLeadArtists.add(pKey);
          usedCovers.add(portrait);
          break;
        }

        if (allowTrackArtFallback) {
          const cleanTrackCover = (portrait || candidate.coverUrl || "").replace(
            /\/\d+x\d+bb\./,
            "/600x600bb."
          );
          if (
            cleanTrackCover &&
            !usedCovers.has(cleanTrackCover) &&
            !BAD_CATEGORY_META_REGEX.test(cleanTrackCover)
          ) {
            chosenSong = candidate;
            chosenArtist = primary;
            chosenCover = cleanTrackCover;
            usedLeadArtists.add(pKey);
            usedCovers.add(cleanTrackCover);
            l1Cache.set(`artist_official_img_v5_${cc}_${pKey}`, cleanTrackCover, 86400);
            break;
          }
        }
      }
    }

    if (chosenSong && pool.length > 0) {
      const alignedPool = pinLeadArtistSongFirst(pool, chosenArtist, chosenSong.id);
      l1Cache.set(`cat_dyn_v8_${cc}_${displayName.toLowerCase().trim()}`, alignedPool, 1800);
      if (displayName !== cat.name) {
        l1Cache.set(`cat_dyn_v8_${cc}_${String(cat.name || "").toLowerCase().trim()}`, alignedPool, 1800);
      }
    }

    if (cc === "PH" && chosenCover && cat.id && (chosenCover !== cat.coverUrl || chosenArtist !== cat.topArtist)) {
      db.update(categories)
        .set({ coverUrl: chosenCover, topArtist: chosenArtist })
        .where(eq(categories.id, cat.id))
        .then(() => l1Cache.del("db_categories_all"))
        .catch(() => {});
    }

    adapted.push({
      ...cat,
      name: displayName,
      description: displayDesc,
      coverUrl: chosenCover || cat.coverUrl || "",
      topArtist: chosenArtist || cat.topArtist || "",
      leadSongId: chosenSong?.id || "",
      leadSongTitle: chosenSong?.title || "",
    });
  }

  const l1Key = `localized_categories_v8_${cc}`;
  const dbCacheId = `dynamic_categories_v8:${cc}`;
  l1Cache.set(l1Key, adapted, 1800);

  if (adapted.filter((c) => Boolean(c.coverUrl)).length >= 25) {
    db.insert(feedCache)
      .values({ id: dbCacheId, mixes: adapted as any, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: feedCache.id,
        set: { mixes: adapted as any, updatedAt: new Date() },
      })
      .catch(() => {});
  }

  return adapted;
}

export async function getLocalizedCategories(
  regionInput?: Partial<RegionInfo> | string,
  forceRefresh = false
): Promise<any[]> {
  const region = normalizeRegion(regionInput);
  const cc = region.countryCode;
  const l1Key = `localized_categories_v8_${cc}`;
  const dbCacheId = `dynamic_categories_v8:${cc}`;

  if (!forceRefresh) {
    const cached = l1Cache.get<any[]>(l1Key);
    if (cached && cached.length >= 25) return cached;

    try {
      const dbRow = await db.query.feedCache.findFirst({ where: eq(feedCache.id, dbCacheId) });
      const stored = dbRow?.mixes as any[] | undefined;
      if (Array.isArray(stored) && stored.length >= 25) {
        l1Cache.set(l1Key, stored, 1800);
        const ageMs = dbRow?.updatedAt ? Date.now() - new Date(dbRow.updatedAt).getTime() : 0;
        if (ageMs > 30 * 60 * 1000 && !inFlightDynamicCategories.has(cc)) {
          const bg = buildDynamicCategoriesFresh(region)
            .catch(() => [])
            .finally(() => inFlightDynamicCategories.delete(cc));
          inFlightDynamicCategories.set(cc, bg);
        }
        return stored;
      }
    } catch {}
  }

  const active = inFlightDynamicCategories.get(cc);
  if (active) return active;

  const fresh = buildDynamicCategoriesFresh(region).finally(() =>
    inFlightDynamicCategories.delete(cc)
  );
  inFlightDynamicCategories.set(cc, fresh);
  return fresh;
}

// ==================== 100% DYNAMIC MULTI-COUNTRY STREAMING ENGINE ====================
interface RawChartEntry {
  artist: string;
  title: string;
  rank: number;
}

function parseSpotifyChartHtml(html: string): RawChartEntry[] {
  if (!html) return [];
  const entries: RawChartEntry[] = [];
  const regex =
    /<td class="text mp"><div><a[^>]*>([^<]+)<\/a>\s*-\s*<a[^>]*>([^<]+)<\/a>/g;
  let match: RegExpExecArray | null;
  let rank = 1;
  while ((match = regex.exec(html)) !== null) {
    const artist = decodeHtmlEntities(match[1]);
    const title = decodeHtmlEntities(match[2]);
    if (artist && title) {
      entries.push({ artist, title, rank: rank++ });
    }
  }
  return entries;
}

function parseAppleStreamingChartHtml(html: string): RawChartEntry[] {
  if (!html) return [];
  const entries: RawChartEntry[] = [];
  const regex = /<td class="mp text"><div>([^<]+)<\/div><\/td>/g;
  let match: RegExpExecArray | null;
  let rank = 1;
  while ((match = regex.exec(html)) !== null) {
    const raw = decodeHtmlEntities(match[1]);
    const sepIdx = raw.indexOf(" - ");
    if (sepIdx > 0) {
      const artist = raw.slice(0, sepIdx).trim();
      const title = raw.slice(sepIdx + 3).trim();
      if (artist && title) {
        entries.push({ artist, title, rank: rank++ });
      }
    }
  }
  return entries;
}

async function lookupItunesTracksByIds(
  trackIds: string[],
  country = "PH"
): Promise<Map<string, Song>> {
  const map = new Map<string, Song>();
  const cleanIds = Array.from(new Set(trackIds.filter((id) => /^\d+$/.test(id))));
  if (cleanIds.length === 0) return map;

  const chunks: string[][] = [];
  for (let i = 0; i < cleanIds.length; i += 175) {
    chunks.push(cleanIds.slice(i, i + 175));
  }

  const responses = await Promise.all(
    chunks.map((chunk) =>
      fastHttp
        .get("https://itunes.apple.com/lookup", {
          params: { id: chunk.join(","), country },
          timeout: 4500,
        })
        .catch(() => ({ data: { results: [] } }))
    )
  );

  for (const res of responses) {
    for (const item of res.data?.results || []) {
      if (item?.wrapperType === "track" && item?.trackId) {
        if (item.artistId && item.artistName) {
          registerOfficialRegionalArtistId(country, item.artistName, item.artistId);
        }
        const normalized = normalizeItunesTrack(item);
        if (normalized.duration >= 45) {
          map.set(String(item.trackId), normalized);
        }
      }
    }
  }
  return map;
}

async function fetchDynamicEditorialPlaylistSongs(
  query: string,
  genreLabel: string
): Promise<Song[]> {
  try {
    const plSearch = await deezerGet("https://api.deezer.com/search/playlist", {
      params: { q: query, limit: 6 },
      timeout: 3500,
    });
    const candidates: any[] = (plSearch.data?.data || []).filter(
      (p: any) =>
        p?.id &&
        (p.nb_tracks || 0) >= 20 &&
        !SPAM_KEYWORDS_REGEX.test(`${p.title || ""} ${p.user?.name || ""}`)
    );
    const chosen = candidates.slice(0, 2);
    if (chosen.length === 0) return [];

    const details = await Promise.all(
      chosen.map((p) =>
        deezerGet(`https://api.deezer.com/playlist/${p.id}`, { timeout: 3800 }).catch(() => null)
      )
    );

    const tracks: Song[] = [];
    for (const d of details) {
      for (const dt of d?.data?.tracks?.data || []) {
        if (dt?.id && dt?.title && (dt?.duration || 0) >= 45) {
          tracks.push(normalizeDeezerTrack(dt, genreLabel));
        }
      }
    }
    return tracks;
  } catch {
    return [];
  }
}

async function resolveChartEntriesToSongs(
  entries: RawChartEntry[],
  seedPool: Song[],
  countryCode: string,
  maxToResolve = 85
): Promise<Song[]> {
  if (entries.length === 0) return [];

  const dedupedEntries: RawChartEntry[] = [];
  const seenEntryKeys = new Set<string>();
  for (const e of entries) {
    const k = `${normalizeSongTitle(e.title)}::${compactArtistKey(extractPrimaryArtistName(e.artist))}`;
    if (!k || k.startsWith("::") || seenEntryKeys.has(k)) continue;
    seenEntryKeys.add(k);
    dedupedEntries.push(e);
    if (dedupedEntries.length >= maxToResolve) break;
  }

  // Index seedPool + PostgreSQL cached chart songs for 0ms resolution
  const fastMap = new Map<string, Song>();
  for (const s of seedPool) {
    const k = `${normalizeSongTitle(s.title)}::${compactArtistKey(extractPrimaryArtistName(s.artist))}`;
    if (k && !fastMap.has(k) && s.duration >= 45 && s.coverUrl) {
      fastMap.set(k, s);
    }
  }

  const chartSyntheticIds = dedupedEntries.map(
    (e) =>
      `chart_${normalizeSongTitle(e.title)}_${compactArtistKey(extractPrimaryArtistName(e.artist))}`
  );

  try {
    if (chartSyntheticIds.length > 0) {
      const dbRows = await db.query.songs.findMany({
        where: inArray(songs.id, chartSyntheticIds),
      });
      for (const row of dbRows) {
        const s = row as unknown as Song;
        const k = `${normalizeSongTitle(s.title)}::${compactArtistKey(
          extractPrimaryArtistName(s.artist)
        )}`;
        if (k && !fastMap.has(k) && s.duration >= 45 && s.coverUrl) {
          fastMap.set(k, s);
        }
      }
    }
  } catch {}

  const resolved = new Array<Song | null>(dedupedEntries.length).fill(null);
  const unresolvedIndices: number[] = [];

  dedupedEntries.forEach((entry, idx) => {
    const k = `${normalizeSongTitle(entry.title)}::${compactArtistKey(
      extractPrimaryArtistName(entry.artist)
    )}`;
    const memHit = l1Cache.get<Song>(`resolved_chart_song_${k}`) || fastMap.get(k);
    if (memHit) {
      resolved[idx] = memHit;
    } else {
      unresolvedIndices.push(idx);
    }
  });

  const newlyResolvedForDb: Array<{ syntheticId: string; song: Song }> = [];

  // Resolve uncached chart entries via Deezer + regional iTunes store fallback
  const batchSize = 6;
  for (let i = 0; i < unresolvedIndices.length; i += batchSize) {
    const batch = unresolvedIndices.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (entryIdx) => {
        const entry = dedupedEntries[entryIdx];
        const normTargetTitle = normalizeSongTitle(entry.title);
        const primaryTarget = extractPrimaryArtistName(entry.artist);
        const k = `${normTargetTitle}::${compactArtistKey(primaryTarget)}`;

        let bestSong: Song | null = null;

        // 1. Fast Deezer match
        const dzRes = await deezerGet("https://api.deezer.com/search", {
          params: { q: `${primaryTarget} ${entry.title}`, limit: 5 },
          timeout: 3000,
        }).catch(() => null);

        for (const dt of dzRes?.data?.data || []) {
          if (!dt?.id || !dt?.title || (dt.duration || 0) < 45) continue;
          const meta = `${dt.title} ${dt.artist?.name || ""} ${dt.album?.title || ""}`;
          if (SPAM_KEYWORDS_REGEX.test(meta)) continue;
          const sameTitle = normalizeSongTitle(dt.title) === normTargetTitle;
          const sameArtist = isStrictArtistMatch(dt.artist?.name || "", primaryTarget, dt.title);
          if (sameTitle && sameArtist) {
            bestSong = normalizeDeezerTrack(dt);
            break;
          }
        }

        // 2. Regional iTunes Store fallback (essential for local indie tracks e.g. PH / JP / KR!)
        if (!bestSong) {
          const itRes = await itunesSearchGet(
            {
              term: `${primaryTarget} ${entry.title}`,
              country: countryCode,
              media: "music",
              entity: "song",
              limit: 4,
            },
            3200
          ).catch(() => null);

          for (const item of itRes?.data?.results || []) {
            const cand = normalizeItunesTrack(item);
            if (cand.duration < 45 || !cand.coverUrl) continue;
            const sameTitle = normalizeSongTitle(cand.title) === normTargetTitle;
            const sameArtist = isStrictArtistMatch(cand.artist, primaryTarget, cand.title);
            if (sameTitle && sameArtist) {
              bestSong = cand;
              break;
            }
          }
        }

        if (bestSong) {
          resolved[entryIdx] = bestSong;
          l1Cache.set(`resolved_chart_song_${k}`, bestSong, 86400);
          newlyResolvedForDb.push({
            syntheticId: `chart_${normTargetTitle}_${compactArtistKey(primaryTarget)}`,
            song: bestSong,
          });
        }
      })
    );
  }

  // Persist newly resolved chart tracks in PostgreSQL `songs` table for instant <5ms future boots
  if (newlyResolvedForDb.length > 0) {
    Promise.all(
      newlyResolvedForDb.map(({ syntheticId, song }) =>
        db
          .insert(songs)
          .values({
            id: syntheticId,
            title: song.title,
            artist: song.artist,
            album: song.album || "",
            coverUrl: song.coverUrl || "",
            audioUrl: song.audioUrl || "",
            duration: song.duration || 180,
            genre: song.genre || "",
            source: song.source || "itunes",
            providerId: song.providerId || song.id,
            playbackMode: "resolver",
            availability: "full",
          })
          .onConflictDoNothing()
          .catch(() => {})
      )
    ).catch(() => {});
  }

  return resolved.filter(Boolean) as Song[];
}

async function fetchCountryStreamingCharts(region: RegionInfo): Promise<{
  dailyStreaming: Song[];
  weeklyStreaming: Song[];
  recentStoreTracks: Song[];
  appleOfficialStreaming: Song[];
  rawArtistsRanking: Array<{ name: string; hits: number }>;
}> {
  const ccLower = region.countryCode.toLowerCase();
  const appleSlug = ccLower === "gb" ? "uk" : ccLower;
  const cacheKey = `country_streaming_bundle_v2_${region.countryCode}`;
  const cached = l1Cache.get<any>(cacheKey);
  if (cached && cached.dailyStreaming?.length >= 35) return cached;

  const [
    spotDailyHtml,
    spotWeeklyHtml,
    appleMostPlayedV2Res,
    appleStreamHtml,
    regionalPlaylistTracks,
    storeRssRes,
  ] = await Promise.all([
    fastHttp
      .get(`https://kworb.net/spotify/country/${ccLower}_daily.html`, { timeout: 4200 })
      .then((r) => String(r.data || ""))
      .catch(() => ""),
    fastHttp
      .get(`https://kworb.net/spotify/country/${ccLower}_weekly.html`, { timeout: 4200 })
      .then((r) => String(r.data || ""))
      .catch(() => ""),
    fastHttp
      .get(
        `https://rss.marketingtools.apple.com/api/v2/${ccLower}/music/most-played/100/songs.json`,
        { timeout: 4200 }
      )
      .catch(() => null),
    fastHttp
      .get(`https://kworb.net/charts/apple_s/${appleSlug}.html`, { timeout: 4200 })
      .then((r) => String(r.data || ""))
      .catch(() => ""),
    fetchDynamicEditorialPlaylistSongs(
      ccLower === "ph" ? "Hot Hits Philippines" : `${region.countryName} Top 50`,
      "Pop"
    ),
    fastHttp
      .get(`https://itunes.apple.com/${ccLower}/rss/topsongs/limit=100/json`, { timeout: 4200 })
      .catch(() => null),
  ]);

  let spotDailyEntries = parseSpotifyChartHtml(spotDailyHtml);
  let spotWeeklyEntries = parseSpotifyChartHtml(spotWeeklyHtml);
  const appleStreamEntries = parseAppleStreamingChartHtml(appleStreamHtml);

  const v2Results: any[] = appleMostPlayedV2Res?.data?.feed?.results || [];
  for (const r of v2Results) {
    if (r?.artistId && r?.artistName) {
      registerOfficialRegionalArtistId(region.countryCode, r.artistName, r.artistId);
    }
  }

  // If a small territory has no dedicated Spotify country chart, fallback dynamically to global streaming chart
  if (spotDailyEntries.length === 0 && appleStreamEntries.length === 0 && v2Results.length === 0) {
    const globalHtml = await fastHttp
      .get("https://kworb.net/spotify/country/global_daily.html", { timeout: 4000 })
      .then((r) => String(r.data || ""))
      .catch(() => "");
    spotDailyEntries = parseSpotifyChartHtml(globalHtml);
  }
  if (spotWeeklyEntries.length === 0) spotWeeklyEntries = spotDailyEntries;

  // Batch-resolve Official Apple Music Streaming Top 100 (v2) + Store RSS IDs in 1 lookup pass!
  const v2Ids = v2Results.map((r) => String(r?.id || "")).filter(Boolean);
  const rssEntries: any[] = storeRssRes?.data?.feed?.entry || [];
  const rssIds = rssEntries.map((e) => String(e?.id?.attributes?.["im:id"] || "")).filter(Boolean);
  const combinedLookupMap = await lookupItunesTracksByIds(
    [...v2Ids, ...rssIds],
    region.countryCode
  );

  const appleOfficialStreaming: Song[] = [];
  for (const r of v2Results) {
    const tid = String(r?.id || "");
    const item = combinedLookupMap.get(tid);
    if (item) {
      appleOfficialStreaming.push({
        ...item,
        releaseDate: r?.releaseDate || item.releaseDate || "",
      });
    }
  }

  const recentStoreTracks: Song[] = [];
  for (const e of rssEntries) {
    const tid = String(e?.id?.attributes?.["im:id"] || "");
    const item = combinedLookupMap.get(tid);
    if (item) {
      recentStoreTracks.push({
        ...item,
        releaseDate: e?.["im:releaseDate"]?.label || item.releaseDate || "",
      });
    }
  }

  // Consensus interleaving of live Spotify {cc} + Official Apple Music {cc} streaming charts!
  const consensusRaw: RawChartEntry[] = [];
  const v2RawEntries: RawChartEntry[] = v2Results.map((r, idx) => ({
    artist: String(r?.artistName || ""),
    title: String(r?.name || ""),
    rank: idx + 1,
  }));
  const primaryAppleRaw = v2RawEntries.length > 0 ? v2RawEntries : appleStreamEntries;
  const maxChartLen = Math.max(spotDailyEntries.length, primaryAppleRaw.length);
  for (let i = 0; i < maxChartLen && consensusRaw.length < 220; i++) {
    if (i < spotDailyEntries.length) consensusRaw.push(spotDailyEntries[i]);
    if (i < primaryAppleRaw.length) consensusRaw.push(primaryAppleRaw[i]);
  }

  // Extract dynamic artist chart frequency directly from the live country streaming charts
  const artistHitCounts = new Map<string, { name: string; hits: number }>();
  for (const entry of [...consensusRaw, ...spotWeeklyEntries.slice(0, 120)]) {
    const primary = extractPrimaryArtistName(entry.artist);
    const key = compactArtistKey(primary);
    if (!key || key.length < 2) continue;
    const prev = artistHitCounts.get(key);
    if (prev) prev.hits++;
    else artistHitCounts.set(key, { name: primary, hits: 1 });
  }

  const seedPool = [...appleOfficialStreaming, ...regionalPlaylistTracks, ...recentStoreTracks];
  const dailyStreaming = await resolveChartEntriesToSongs(
    consensusRaw,
    seedPool,
    region.countryCode,
    125
  );

  // Weekly deep cuts not already in top 40 of dailyStreaming
  const topDailyKeys = new Set(
    dailyStreaming
      .slice(0, 40)
      .map(
        (s) =>
          `${normalizeSongTitle(s.title)}::${compactArtistKey(extractPrimaryArtistName(s.artist))}`
      )
  );
  const weeklyFilteredRaw = spotWeeklyEntries.filter((e) => {
    const k = `${normalizeSongTitle(e.title)}::${compactArtistKey(
      extractPrimaryArtistName(e.artist)
    )}`;
    return !topDailyKeys.has(k);
  });
  const weeklyStreaming = await resolveChartEntriesToSongs(
    weeklyFilteredRaw,
    seedPool,
    region.countryCode,
    75
  );

  const bundle = {
    dailyStreaming:
      dailyStreaming.length >= 25
        ? dailyStreaming
        : [...appleOfficialStreaming, ...dailyStreaming, ...regionalPlaylistTracks],
    weeklyStreaming:
      weeklyStreaming.length >= 20
        ? weeklyStreaming
        : [...weeklyStreaming, ...appleOfficialStreaming.slice(25), ...regionalPlaylistTracks.slice(15)],
    recentStoreTracks,
    appleOfficialStreaming,
    rawArtistsRanking: Array.from(artistHitCounts.values()).sort((a, b) => b.hits - a.hits),
  };

  l1Cache.set(cacheKey, bundle, 1800);
  return bundle;
}

// ==================== DYNAMIC GENRE TAXONOMY & REGION-SCOPED MIXES ====================
interface DynamicGenreTaxonomy {
  apple: Array<{ id: string; name: string; norm: string }>;
}

async function discoverAppleGenreTaxonomy(countryCode: string): Promise<DynamicGenreTaxonomy> {
  const cc = countryCode.toLowerCase();
  const cacheKey = `apple_genre_taxonomy_v2_${cc}`;
  const cached = l1Cache.get<DynamicGenreTaxonomy>(cacheKey);
  if (cached) return cached;

  const appleRes = await fastHttp
    .get(`https://itunes.apple.com/WebObjects/MZStoreServices.woa/ws/genres?id=34&cc=${cc}`, {
      timeout: 4000,
    })
    .catch(() => null);

  const apple: DynamicGenreTaxonomy["apple"] = [];
  const walk = (nodeMap: any) => {
    if (!nodeMap || typeof nodeMap !== "object") return;
    for (const [id, obj] of Object.entries(nodeMap as Record<string, any>)) {
      if (obj?.name) {
        apple.push({
          id: String(id),
          name: String(obj.name),
          norm: normalizeArtistKey(String(obj.name)),
        });
      }
      if (obj?.subgenres) walk(obj.subgenres);
    }
  };
  walk(appleRes?.data?.["34"]?.subgenres);

  const taxonomy = { apple };
  if (apple.length > 0) l1Cache.set(cacheKey, taxonomy, 43200);
  return taxonomy;
}

function curateCleanTrackList(
  candidates: Song[],
  maxPerArtist: number,
  targetCount: number,
  excludeKeys?: Set<string>,
  avoidLeadingCovers?: Set<string>
): Song[] {
  const out: Song[] = [];
  const seenKeys = new Set<string>();
  const artistCounts = new Map<string, number>();
  const leadCovers = new Set<string>();

  for (const song of candidates) {
    if (!song?.title || !song?.artist || !song?.coverUrl) continue;
    if (!song.duration || song.duration < 45) continue;
    const meta = `${song.title} ${song.artist} ${song.album || ""} ${song.genre || ""}`;
    if (
      SPAM_KEYWORDS_REGEX.test(meta) ||
      VARIANT_VERSION_REGEX.test(song.title) ||
      COMPILATION_ALBUM_REGEX.test(`${song.title} ${song.album || ""}`)
    ) {
      continue;
    }
    if (/children's music/i.test(song.genre || "")) continue;

    // Keep the top 10 visible showcase slots visually unique (no duplicate album covers side-by-side)
    if (out.length < 10) {
      if (leadCovers.has(song.coverUrl)) continue;
      if (out.length < 5 && avoidLeadingCovers?.has(song.coverUrl)) continue;
    }

    const normTitle = normalizeSongTitle(song.title);
    const primaryKey =
      compactArtistKey(extractPrimaryArtistName(song.artist)) || compactArtistKey(song.artist);
    if (!normTitle || !primaryKey) continue;

    const dedupeKey = `${normTitle}::${primaryKey}`;
    if (seenKeys.has(dedupeKey) || excludeKeys?.has(dedupeKey)) continue;

    const count = artistCounts.get(primaryKey) || 0;
    if (count >= maxPerArtist) continue;

    seenKeys.add(dedupeKey);
    artistCounts.set(primaryKey, count + 1);
    leadCovers.add(song.coverUrl);
    out.push(song);
    if (out.length >= targetCount) break;
  }
  return out;
}

async function fetchRegionGenreMixSongs(
  genreName: string,
  slug: string,
  region: RegionInfo,
  taxonomy: DynamicGenreTaxonomy,
  countryChartBundle: { dailyStreaming: Song[]; weeklyStreaming: Song[]; appleOfficialStreaming?: Song[] },
  targetCount = 55
): Promise<{ songs: Song[]; datedTracks: Song[] }> {
  const cc = region.countryCode;
  const cacheKey = `region_genre_mix_v4_${cc}_${slug}_${targetCount}`;
  const cached = l1Cache.get<{ songs: Song[]; datedTracks: Song[] }>(cacheKey);
  if (cached && cached.songs.length >= 35) return cached;

  const isRegionalLocalSlot = slug === "opm" || /pilipino/i.test(genreName);

  // If this is the regional local hits slot (OPM in PH, or "{Country} Hits" in US/JP/GB/CA/etc.)
  if (isRegionalLocalSlot && cc !== "PH") {
    const localChartSongs = curateCleanTrackList(
      [...countryChartBundle.dailyStreaming, ...countryChartBundle.weeklyStreaming],
      3,
      targetCount
    );
    const out = { songs: localChartSongs, datedTracks: localChartSongs.filter((s) => Boolean(s.releaseDate)) };
    l1Cache.set(cacheKey, out, 1800);
    return out;
  }

  // Build localized playlist & regional store queries for this exact country + genre!
  let playlistQuery = `${genreName} ${region.countryName}`;
  let storeQuery = `${genreName} Hits`;
  const matchTerms: string[] = [normalizeArtistKey(genreName), normalizeArtistKey(slug)];

  if (isRegionalLocalSlot && cc === "PH") {
    playlistQuery = "Tatak Pinoy OPM";
    storeQuery = "Modern OPM Hits";
    matchTerms.push("pinoy pop", "opm", "original pilipino");
  } else if (slug === "hip-hop" || /hip-hop|rap/i.test(genreName)) {
    playlistQuery = cc === "PH" ? "Pinoy Rap Hits" : `${region.countryName} Hip Hop Rap`;
    storeQuery = cc === "PH" ? "Pinoy Hip Hop Rap" : "Hip Hop Rap Hits";
    matchTerms.push("hip hop rap", "hip hop");
  } else if (slug === "indie" || /indie/i.test(genreName)) {
    playlistQuery = cc === "PH" ? "OPM Indie Band" : `Indie Hits ${region.countryName}`;
    storeQuery = cc === "PH" ? "OPM Indie Pop" : "Indie Pop Rock";
    matchTerms.push("indie rock", "indie pop", "alternative");
  } else if (slug === "rnb-soul" || /r&b|soul/i.test(genreName)) {
    playlistQuery = cc === "PH" ? "OPM R&B Chill" : `R&B Hits ${region.countryName}`;
    storeQuery = cc === "PH" ? "Pinoy R&B Soul" : "R&B Soul Hits";
    matchTerms.push("r b soul", "neo soul");
  } else if (slug === "rock" || /rock/i.test(genreName)) {
    playlistQuery = cc === "PH" ? "Pinoy Rock Anthems" : `Rock Hits ${region.countryName}`;
    storeQuery = cc === "PH" ? "Modern Pinoy Rock" : "Modern Rock Anthems";
    matchTerms.push("rock");
  } else if (slug === "k-pop" || /k-pop|kpop/i.test(genreName)) {
    playlistQuery = "K-Pop Daebak Hits";
    storeQuery = "K-Pop Top Hits";
    matchTerms.push("k pop");
  } else if (slug === "dance" || /dance|edm/i.test(genreName)) {
    playlistQuery = "EDM Dance Hits";
    storeQuery = "EDM Electronic Dance";
    matchTerms.push("dance", "electronic", "house");
  } else if (slug === "pop" || /pop/i.test(genreName)) {
    playlistQuery = `Top Pop ${region.countryName}`;
    storeQuery = "Today Pop Hits";
    matchTerms.push("pop");
  }

  const appleIds = taxonomy.apple
    .filter((g) => matchTerms.some((t) => t.length >= 3 && (g.norm === t || g.norm.includes(t))))
    .map((g) => g.id)
    .slice(0, 2);

  const [playlistSongs, secondaryPlaylistSongs, storeSearchRes, appleRssResponses] =
    await Promise.all([
      fetchDynamicEditorialPlaylistSongs(playlistQuery, genreName),
      isRegionalLocalSlot && cc === "PH"
        ? fetchDynamicEditorialPlaylistSongs("OPM Hits Philippines", genreName)
        : Promise.resolve([] as Song[]),
      itunesSearchGet(
        { term: storeQuery, country: cc, media: "music", entity: "song", limit: 110 },
        4000
      ).catch(() => ({ data: { results: [] } })),
      Promise.all(
        appleIds.map((aid) =>
          fastHttp
            .get(
              `https://itunes.apple.com/${cc.toLowerCase()}/rss/topsongs/limit=100/genre=${aid}/json`,
              { timeout: 4000 }
            )
            .catch(() => null)
        )
      ),
    ]);

  const rssEntries: any[] = [];
  for (const r of appleRssResponses) {
    for (const e of r?.data?.feed?.entry || []) rssEntries.push(e);
  }
  const rssIds = rssEntries.map((e) => String(e?.id?.attributes?.["im:id"] || "")).filter(Boolean);
  const rssMap = await lookupItunesTracksByIds(rssIds, cc);

  const minModernYear = slug === "rock" ? 2004 : 2015;
  const rssSongs: Song[] = [];
  for (const e of rssEntries) {
    const tid = String(e?.id?.attributes?.["im:id"] || "");
    const item = rssMap.get(tid);
    if (!item) continue;
    const rel = e?.["im:releaseDate"]?.label || item.releaseDate || "";
    const yr = parseInt(rel.slice(0, 4), 10);
    if (yr && yr < minModernYear) continue;
    if (COMPILATION_ALBUM_REGEX.test(item.album || "")) continue;
    rssSongs.push({ ...item, genre: genreName, releaseDate: rel });
  }

  const storeSongs: Song[] = (storeSearchRes?.data?.results || [])
    .filter((item: any) => {
      if (item?.artistId && item?.artistName) {
        registerOfficialRegionalArtistId(cc, item.artistName, item.artistId);
      }
      const col = String(item?.collectionName || "");
      const g = String(item?.primaryGenreName || "");
      const yr = parseInt(String(item?.releaseDate || "").slice(0, 4), 10);
      if (yr && yr < minModernYear) return false;
      if (slug === "dance" && !/dance|electronic|house|edm/i.test(`${g} ${col}`)) return false;
      return !COMPILATION_ALBUM_REGEX.test(col) && !/children/i.test(g);
    })
    .map((item: any) => ({ ...normalizeItunesTrack(item), genre: genreName }));

  // Pull matching-genre tracks directly from this country's live streaming chart!
  const chartGenreMatches = [
    ...(countryChartBundle.appleOfficialStreaming || []),
    ...countryChartBundle.dailyStreaming,
    ...countryChartBundle.weeklyStreaming,
  ].filter((s) => {
    const gNorm = normalizeArtistKey(s.genre || "");
    if (isRegionalLocalSlot && cc === "PH") {
      return /pinoy|opm|tagalog|pilipino/i.test(s.genre || "");
    }
    return matchTerms.some((t) => t.length >= 3 && gNorm.includes(t));
  });

  const sources =
    isRegionalLocalSlot && cc === "PH"
      ? [chartGenreMatches, storeSongs, playlistSongs, secondaryPlaylistSongs, rssSongs]
      : slug === "pop" || slug === "dance"
        ? [chartGenreMatches, rssSongs, storeSongs, playlistSongs]
        : [chartGenreMatches, playlistSongs, storeSongs, rssSongs];

  const nonEmptySources = sources.filter((s) => s.length > 0);
  const interleaved: Song[] = [];
  const maxLen = Math.max(0, ...nonEmptySources.map((s) => s.length));
  for (let i = 0; i < maxLen; i++) {
    for (const src of nonEmptySources) {
      if (i < src.length) interleaved.push(src[i]);
    }
  }

  const curated = curateCleanTrackList(interleaved, 3, targetCount);
  const datedTracks = [...rssSongs, ...storeSongs].filter((s) => Boolean(s.releaseDate));
  const payload = { songs: curated, datedTracks };
  if (curated.length >= 25) l1Cache.set(cacheKey, payload, 1800);
  return payload;
}

export async function fetchCategoryCuratedSongs(
  categoryName: string,
  limit = 60,
  regionInput?: Partial<RegionInfo> | string,
  pinnedLead?: { topArtist?: string; leadSongId?: string }
): Promise<Song[]> {
  const region = normalizeRegion(regionInput);
  const cc = region.countryCode;
  const clean = (categoryName || "").toLowerCase().trim();
  const cacheKey = `cat_dyn_v8_${cc}_${clean}`;

  const cached = l1Cache.get<Song[]>(cacheKey);
  if (cached && cached.length >= 25) {
    const aligned = pinnedLead?.topArtist
      ? pinLeadArtistSongFirst(cached, pinnedLead.topArtist, pinnedLead.leadSongId)
      : cached;
    return aligned.slice(0, limit);
  }

  const basePool = await resolveCategoryBasePool(categoryName, region);
  if (basePool.length > 0) {
    const aligned = pinnedLead?.topArtist
      ? pinLeadArtistSongFirst(basePool, pinnedLead.topArtist, pinnedLead.leadSongId)
      : basePool;
    l1Cache.set(cacheKey, aligned, 1800);
    return aligned.slice(0, limit);
  }

  return searchItunes(categoryName, limit, cc);
}

// ==================== REGION-AWARE SINGLE-STAGE SEARCH + POSTGRESQL CACHE ====================
const inFlightSearches = new Map<string, Promise<SearchResult>>();

async function computeSearchCatalogFresh(
  term: string,
  effectiveLimit: number,
  region: RegionInfo,
  dbKey: string,
  fast = false
): Promise<SearchResult> {
  const cc = region.countryCode;
  const cleanTerm = term.trim().toLowerCase();
  const localizedCats = fast
    ? l1Cache.get<any[]>(`localized_categories_v8_${cc}`) || []
    : await getLocalizedCategories(region);
  const matchedCategory = localizedCats.find((c: any) => {
    const cName = (c.name || "").toLowerCase();
    return (
      cName === cleanTerm ||
      (cleanTerm === "opm" && /pilipino/i.test(cName)) ||
      cleanTerm.replace(/\s+/g, "-") === cName.replace(/\s+/g, "-")
    );
  });

  let songsResult: Song[] = [];
  let dzArtistCandidates: any[] = [];
  const dzTrackPortraitMap = new Map<string, string>();

  if (matchedCategory) {
    songsResult = await fetchCategoryCuratedSongs(matchedCategory.name, effectiveLimit, region, {
      topArtist: matchedCategory.topArtist,
      leadSongId: matchedCategory.leadSongId,
    });
  } else {
    const rawLimit = fast
      ? Math.min(45, Math.max(30, effectiveLimit))
      : Math.min(100, Math.max(70, effectiveLimit + 25));
    const itunesPromise = itunesSearchGet(
      { term: term.trim(), country: cc, media: "music", entity: "song", limit: rawLimit },
      fast ? 1300 : 1800
    ).catch(() => ({ data: { results: [] } }));
    const dzPromise = deezerGet("https://api.deezer.com/search", {
      params: { q: term.trim(), limit: Math.min(90, rawLimit) },
      timeout: fast ? 1200 : 1600,
    }).catch(() => ({ data: { data: [] } }));
    const dzArtistsPromise =
      cleanTerm.length >= 2
        ? deezerGet("https://api.deezer.com/search/artist", {
            params: { q: term.trim(), limit: 8 },
            timeout: fast ? 1000 : 1400,
          }).catch(() => ({ data: { data: [] } }))
        : Promise.resolve({ data: { data: [] } });

    let storeRes: { data: { results: any[] } } = { data: { results: [] } };
    let dzRes: { data: { data: any[] } } = { data: { data: [] } };
    let dzArtistsRes: { data: { data: any[] } } = { data: { data: [] } };

    if (fast) {
      // Zero-extra-wait live-typing mode:
      // Launch iTunes (regional PH/OPM) + Deezer + Deezer Artists in parallel, and return the
      // INSTANT iTunes resolves (~350-550ms) merging whatever Deezer data already arrived (0ms extra wait!).
      // If Deezer finishes slightly after, silently warm full merged cache in background.
      const pItunes = itunesPromise.then((r) => {
        storeRes = r;
      });
      const pDz = dzPromise.then((r) => {
        dzRes = r;
      });
      const pDzArt = dzArtistsPromise.then((r) => {
        dzArtistsRes = r;
      });

      await pItunes;
      // Only wait for Deezer if iTunes returned < 3 tracks; otherwise 0ms extra wait!
      if (!Array.isArray(storeRes.data?.results) || storeRes.data.results.length < 3) {
        await Promise.all([pDz, pDzArt]);
      } else {
        // Keep promises observed so no unhandled rejections
        Promise.all([pDz, pDzArt]).catch(() => {});
      }
    } else {
      // Full search always merges BOTH complete regional iTunes + Deezer catalogs before caching to Postgres
      const [storeR, dzR, dzArtR] = await Promise.all([
        itunesPromise,
        dzPromise,
        dzArtistsPromise,
      ]);
      storeRes = storeR;
      dzRes = dzR;
      dzArtistsRes = dzArtR;
    }

    dzArtistCandidates = dzArtistsRes.data?.data || [];
    const itunesNormalized: Song[] = [];
    const seenTrackIds = new Set<string>();

    for (const item of storeRes.data?.results || []) {
      const tid = String(item.trackId || "");
      if (tid && seenTrackIds.has(tid)) continue;
      if (tid) seenTrackIds.add(tid);
      itunesNormalized.push(normalizeItunesTrack(item));
    }

    const dzNormalized: Song[] = [];
    const popularityMap = new Map<string, number>();

    // Seed popularityMap with live regional Top Artists fan counts from L1 cache (0ms)
    const cachedTopArtists = l1Cache.get<any[]>(`top_artists_v14:${cc}`) || [];
    for (const ta of cachedTopArtists) {
      const k = compactArtistKey(ta?.name);
      if (k && Number(ta?.nb_fan) > 0) {
        popularityMap.set(`art::${k}`, Number(ta.nb_fan));
      }
    }
    for (const da of dzArtistCandidates) {
      const k = compactArtistKey(da?.name);
      if (k && Number(da?.nb_fan) > 0) {
        const prev = popularityMap.get(`art::${k}`) || 0;
        if (Number(da.nb_fan) > prev) popularityMap.set(`art::${k}`, Number(da.nb_fan));
      }
    }

    for (const dt of dzRes.data?.data || []) {
      if (!dt?.id || !dt?.title) continue;
      const artName = dt.artist?.name || "";
      const portrait = dt.artist?.picture_xl || dt.artist?.picture_big || dt.artist?.picture_medium;
      if (artName && isValidDeezerArtistPortrait(portrait)) {
        const aKey = compactArtistKey(artName) || artName.toLowerCase();
        if (!dzTrackPortraitMap.has(aKey)) dzTrackPortraitMap.set(aKey, portrait);
        l1Cache.set(`artist_img_v4_${aKey}`, portrait, 86400);
      }
      const normalizedDz = normalizeDeezerTrack(dt);
      const trackPopKey = `${normalizeSongTitle(normalizedDz.title)}::${compactArtistKey(extractPrimaryArtistName(normalizedDz.artist)) || compactArtistKey(normalizedDz.artist)}`;
      const dzRank = Number(dt.rank || 0);
      if (dzRank > (popularityMap.get(trackPopKey) || 0)) {
        popularityMap.set(trackPopKey, dzRank);
      }
      dzNormalized.push(normalizedDz);
    }

    // Interleave iTunes (best for regional OPM/PH) + Deezer (best for global popularity rank)
    // so neither provider's #1 hit gets penalized by array order!
    const normalized: Song[] = [];
    const maxLen = Math.max(itunesNormalized.length, dzNormalized.length);
    for (let i = 0; i < maxLen; i++) {
      if (i < itunesNormalized.length) normalized.push(itunesNormalized[i]);
      if (i < dzNormalized.length) normalized.push(dzNormalized[i]);
    }

    songsResult = deduplicateAndRankSongs(normalized, term.trim(), popularityMap).slice(
      0,
      effectiveLimit
    );
  }

  const artistsMap = new Map<
    string,
    {
      id: string;
      name: string;
      imageUrl?: string;
      hasOfficialPortrait?: boolean;
      nb_fan?: number;
      genre?: string;
      sampleTitle?: string;
      score: number;
    }
  >();
  const seenAlbums = new Set<string>();
  const albums: SearchResult["albums"] = [];

  const normQueryTitle = normalizeSongTitle(cleanTerm);
  const queryLooksLikeSongTitle =
    Boolean(normQueryTitle) &&
    songsResult.slice(0, 3).some((s) => normalizeSongTitle(s.title) === normQueryTitle);

  if (!matchedCategory) {
    for (const da of dzArtistCandidates) {
      const aName = (da.name || "").trim();
      if (!aName || /various|soundtrack|karaoke|tribute|instrumental/i.test(aName)) continue;
      const key = compactArtistKey(aName) || aName.toLowerCase();
      const normA = normalizeArtistKey(aName);
      const normQ = normalizeArtistKey(cleanTerm);
      const isExactQuery = normA === normQ || key === compactArtistKey(cleanTerm);
      const startsWith = normA.startsWith(normQ);
      const queryIncludes =
        !cleanTerm.includes(" ") &&
        cleanTerm.length <= 12 &&
        cleanTerm.includes(normA) &&
        normA.length >= 4;

      if (isExactQuery || startsWith || queryIncludes) {
        const songByArtist = songsResult.find((s) => isStrictArtistMatch(s.artist, aName, s.title));
        const fans = Number(da.nb_fan || 0);
        // Reject obscure song-title homonym bands (e.g. 11-listener "I'LL BE" or 0-fan "I'll Be Missing You")
        if (!songByArtist && songsResult.length > 0 && (fans < 1500 || queryLooksLikeSongTitle)) {
          continue;
        }
        const dzPortraitRaw = da.picture_xl || da.picture_big || da.picture_medium || "";
        const dzPortrait = isValidDeezerArtistPortrait(dzPortraitRaw) ? dzPortraitRaw : "";
        if (fans > 0) l1Cache.set(`artist_fans_v5_${key}`, fans, 3600);
        const candidateScore =
          (isExactQuery ? 3500 : startsWith ? 1200 : 450) +
          Math.min(500, Math.round(fans / 5000)) +
          (songByArtist ? 600 : 0);
        const existing = artistsMap.get(key);
        if (!existing || candidateScore > existing.score) {
          artistsMap.set(key, {
            id: `art_${encodeURIComponent(aName.toLowerCase())}`,
            name: aName,
            imageUrl: dzPortrait || songByArtist?.coverUrl || "",
            hasOfficialPortrait: Boolean(dzPortrait),
            nb_fan: fans,
            genre: songByArtist?.genre || "",
            sampleTitle: songByArtist?.title,
            score: candidateScore,
          });
        }
      }
    }
  }

  if (matchedCategory?.topArtist) {
    const leadName = String(matchedCategory.topArtist).trim();
    const leadKey = compactArtistKey(leadName) || leadName.toLowerCase();
    const leadSong = songsResult.find(
      (s) => compactArtistKey(extractPrimaryArtistName(s.artist)) === leadKey
    );
    if (leadName && leadKey) {
      artistsMap.set(leadKey, {
        id: `art_${encodeURIComponent(leadName.toLowerCase())}`,
        name: leadName,
        imageUrl: matchedCategory.coverUrl || leadSong?.coverUrl || "",
        hasOfficialPortrait: Boolean(matchedCategory.coverUrl),
        genre: matchedCategory.name,
        sampleTitle: matchedCategory.leadSongTitle || leadSong?.title,
        score: 5000,
      });
    }
  }

  songsResult.forEach((s, idx) => {
    // Extract primary artist + co-artists (e.g. "Adie & Janine Berdin" -> both "Adie" and "Janine Berdin") for top hits
    const primaryName = extractPrimaryArtistName(s.artist)?.trim() || s.artist?.trim();
    const artistNames: string[] = [];
    if (primaryName) artistNames.push(primaryName);
    if (idx < 3 && s.artist) {
      const coParts = s.artist
        .split(/,\s*|\s+(?:&|\bfeat\b\.?|\bfeaturing\b|\bft\b\.?|\bwith\b|\bx\b|\band\b)\s+/i)
        .map((p) => p.trim())
        .filter((p) => p.length >= 2);
      for (const p of coParts) {
        if (!artistNames.some((n) => n.toLowerCase() === p.toLowerCase())) {
          artistNames.push(p);
        }
      }
    }

    artistNames.forEach((aName, aIdx) => {
      const key = compactArtistKey(aName) || aName.toLowerCase();
      const normA = normalizeArtistKey(aName);
      const normQ = normalizeArtistKey(cleanTerm);
      let score = 0;
      if (matchedCategory) score = Math.max(10, 1000 - idx * 20);
      else if (normA === normQ) score = 2800;
      else if (normA.startsWith(normQ)) score = 1500;
      else if (cleanTerm.includes(normA) && normA.length >= 3) score = 1100;
      else if (idx === 0) score = aIdx === 0 ? 2400 : 2100;
      else if (idx === 1) score = aIdx === 0 ? 1600 : 1300;
      else if (idx === 2) score = aIdx === 0 ? 1100 : 850;
      else if (idx === 3) score = 750;
      else if (idx === 4) score = 500;

      if (score > 0 && !artistsMap.has(key)) {
        const dzTrackPortrait = dzTrackPortraitMap.get(key) || "";
        artistsMap.set(key, {
          id: `art_${encodeURIComponent(aName.toLowerCase())}`,
          name: aName,
          imageUrl: dzTrackPortrait || s.coverUrl,
          hasOfficialPortrait: Boolean(dzTrackPortrait),
          genre: s.genre || "",
          sampleTitle: s.title,
          score,
        });
      }
    });

    if (s.album && !seenAlbums.has(s.album.toLowerCase())) {
      seenAlbums.add(s.album.toLowerCase());
      albums.push({
        id: `alb_${encodeURIComponent(s.album.toLowerCase())}`,
        title: s.album,
        artist: s.artist,
        coverUrl: s.coverUrl,
      });
    }
  });

  const topCandidates = Array.from(artistsMap.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);

  // Instant 0ms portrait resolution from L1 cache & Deezer track/artist payloads,
  // with a strict 450ms race budget so Search NEVER stalls for 3-5 seconds!
  const pinnedCategoryArtistKey = matchedCategory?.topArtist
    ? compactArtistKey(matchedCategory.topArtist)
    : "";
  await Promise.all(
    topCandidates.map(async (art) => {
      const aKey = compactArtistKey(art.name) || art.name.toLowerCase();
      if (
        pinnedCategoryArtistKey &&
        aKey === pinnedCategoryArtistKey &&
        matchedCategory?.coverUrl
      ) {
        art.imageUrl = matchedCategory.coverUrl;
        art.hasOfficialPortrait = true;
        return;
      }
      const cachedOfficial =
        l1Cache.get<string>(`artist_official_img_v5_${cc}_${aKey}`) ||
        l1Cache.get<any>(`artist_v12:${cc}:${aKey}`)?.coverUrl ||
        "";
      if (cachedOfficial && isValidCoverUrl(cachedOfficial)) {
        art.imageUrl = cachedOfficial;
        art.hasOfficialPortrait = true;
        return;
      }
      if (art.hasOfficialPortrait && art.imageUrl && isValidCoverUrl(art.imageUrl)) {
        return;
      }
      const resolvePromise = resolveArtistImage(art.name, cc, art.sampleTitle).catch(() => "");
      // In fast live-typing mode, add ZERO extra wait (0ms) — use L1 cache / Deezer portraits immediately
      // and self-heal the cached L1 payload in-place as soon as background resolveArtistImage completes!
      if (fast) {
        resolvePromise.then((lateImg) => {
          if (!lateImg || !isValidCoverUrl(lateImg)) return;
          const cached = l1Cache.get<SearchResult>(`fast:${dbKey}`);
          if (!cached?.artists) return;
          const match = cached.artists.find(
            (x) => x.name.toLowerCase() === art.name.toLowerCase()
          );
          if (match) {
            match.imageUrl = lateImg;
            match.coverUrl = lateImg;
          }
        });
        return;
      }
      const fastImg = await Promise.race<string>([
        resolvePromise,
        new Promise<string>((resolve) => setTimeout(() => resolve(""), 350)),
      ]);
      if (fastImg && isValidCoverUrl(fastImg)) {
        art.imageUrl = fastImg;
        art.hasOfficialPortrait = true;
      } else {
        resolvePromise.then((lateImg) => {
          if (!lateImg || !isValidCoverUrl(lateImg)) return;
          const cached = l1Cache.get<SearchResult>(dbKey);
          if (!cached?.artists) return;
          const match = cached.artists.find(
            (x) => x.name.toLowerCase() === art.name.toLowerCase()
          );
          if (match) {
            match.imageUrl = lateImg;
            match.coverUrl = lateImg;
          }
        });
      }
    })
  );

  const seenCovers = new Set<string>();
  const seenNames = new Set<string>();
  const artistsRaw: Array<SearchResult["artists"][number] & { _sortScore: number }> = [];
  for (const a of topCandidates) {
    const norm = a.name.toLowerCase().trim();
    if (seenNames.has(norm)) continue;
    seenNames.add(norm);
    if (!a.imageUrl && topCandidates.some((c) => Boolean(c.imageUrl))) continue;
    if (a.hasOfficialPortrait && a.imageUrl && seenCovers.has(a.imageUrl)) continue;
    if (a.hasOfficialPortrait && a.imageUrl) seenCovers.add(a.imageUrl);

    const verifiedFans =
      a.nb_fan || l1Cache.get<number>(`artist_fans_v5_${compactArtistKey(a.name)}`) || 0;
    const stats = computeArtistMonthlyListeners(a.name, verifiedFans);
    const fanBoost =
      verifiedFans > 0 ? Math.min(750, Math.round(Math.log10(Math.max(10, verifiedFans)) * 120)) : 0;
    artistsRaw.push({
      id: a.id,
      name: a.name,
      imageUrl: a.imageUrl,
      coverUrl: a.imageUrl,
      genre: a.genre || undefined,
      nb_fan: stats.monthlyListeners || undefined,
      monthlyListeners: stats.monthlyListeners || undefined,
      listeners: stats.listenersFormatted || undefined,
      _sortScore: a.score + fanBoost,
    });
  }
  const artists: SearchResult["artists"] = artistsRaw
    .sort((x, y) => y._sortScore - x._sortScore)
    .map(({ _sortScore, ...rest }) => rest);

  const payload: SearchResult = {
    songs: songsResult,
    artists,
    albums: albums.slice(0, 15),
  };

  if (songsResult.length > 0) {
    if (fast) {
      l1Cache.set(`fast:${dbKey}`, payload, 300);
    } else {
      l1Cache.set(dbKey, payload, 1800);
      db.insert(searchCache)
        .values({
          key: dbKey,
          data: payload as any,
          expireAt: new Date(Date.now() + 6 * 60 * 60 * 1000),
        })
        .onConflictDoUpdate({
          target: searchCache.key,
          set: { data: payload as any, expireAt: new Date(Date.now() + 6 * 60 * 60 * 1000) },
        })
        .catch(() => {});
    }
  }

  return payload;
}

export async function searchCatalog(
  term: string,
  limit = 60,
  regionInput?: Partial<RegionInfo> | string,
  fast = false
): Promise<SearchResult> {
  const region = normalizeRegion(regionInput);
  const cleanTerm = term ? term.trim().toLowerCase() : "";
  if (!cleanTerm) return { songs: [], artists: [], albums: [] };
  const effectiveLimit = Math.min(80, Math.max(40, limit || 60));
  const dbKey = `search_v19:${region.countryCode}:${cleanTerm}:${effectiveLimit}`;
  const activeKey = fast ? `fast:${dbKey}` : dbKey;

  // Self-healing guard: if term is a Category, verify cached #1 artist & cover match live Category card!
  const isAlignedWithLiveCategory = (data?: SearchResult): boolean => {
    if (!data || !Array.isArray(data.songs) || data.songs.length === 0) return false;
    const liveCats = l1Cache.get<any[]>(`localized_categories_v8_${region.countryCode}`);
    if (!liveCats) return true;
    const cat = liveCats.find((c: any) => {
      const cName = String(c?.name || "").toLowerCase();
      return (
        cName === cleanTerm ||
        (cleanTerm === "opm" && /pilipino/i.test(cName)) ||
        cleanTerm.replace(/\s+/g, "-") === cName.replace(/\s+/g, "-")
      );
    });
    if (!cat?.topArtist) return true;
    const a0 = data.artists?.[0];
    if (!a0) return false;
    return (
      compactArtistKey(a0.name) === compactArtistKey(cat.topArtist) &&
      (!cat.coverUrl || a0.coverUrl === cat.coverUrl)
    );
  };

  // Always check full L1 cache first (0ms), then fast L1 cache if in fast typing mode
  const memCached = l1Cache.get<SearchResult>(dbKey);
  if (memCached && isAlignedWithLiveCategory(memCached)) return memCached;

  if (fast) {
    const fastCached = l1Cache.get<SearchResult>(activeKey);
    if (fastCached && isAlignedWithLiveCategory(fastCached)) return fastCached;
  }

  try {
    const dbRow = await db.query.searchCache.findFirst({ where: eq(searchCache.key, dbKey) });
    const cachedData = dbRow?.data as SearchResult | undefined;
    if (cachedData && isAlignedWithLiveCategory(cachedData)) {
      l1Cache.set(dbKey, cachedData, 1800);
      if (dbRow && dbRow.expireAt <= new Date() && !inFlightSearches.has(dbKey)) {
        const bg = computeSearchCatalogFresh(term, effectiveLimit, region, dbKey, false).finally(
          () => inFlightSearches.delete(dbKey)
        );
        inFlightSearches.set(dbKey, bg);
      }
      return cachedData;
    }
  } catch {}

  const existing = inFlightSearches.get(activeKey) || inFlightSearches.get(dbKey);
  if (existing) return existing;

  const fresh = computeSearchCatalogFresh(term, effectiveLimit, region, dbKey, fast).finally(() =>
    inFlightSearches.delete(activeKey)
  );
  inFlightSearches.set(activeKey, fresh);
  return fresh;
}

// ==================== REGION-SCOPED DYNAMIC HOME FEED ====================
const homeFeedRefreshPromises = new Map<string, Promise<any>>();

const HOLIDAY_CAROL_REGEX =
  /\b(?:joy to the world|silent night|jingle bells|o holy night|hark the herald|deck the halls|we wish you a merry christmas|first noel|little drummer boy|away in a manger|santa claus is coming|frosty the snowman|rudolph the red)\b/i;

async function buildFreshHomeFeed(region: RegionInfo): Promise<any> {
  const cc = region.countryCode;
  const cacheId = `home_feed_full_v18:${cc}`;

  const [chartBundle, taxonomy, activeGenres] = await Promise.all([
    fetchCountryStreamingCharts(region),
    discoverAppleGenreTaxonomy(cc),
    db.query.genres.findMany({ where: eq(genres.active, true), orderBy: [asc(genres.order)] }),
  ]);

  const selectedGenres = activeGenres.slice(0, 8);
  const builtGenreResults: Array<{ songs: Song[]; datedTracks: Song[] }> = [];
  for (let i = 0; i < selectedGenres.length; i += 4) {
    const wave = selectedGenres.slice(i, i + 4);
    const waveOut = await Promise.all(
      wave.map((g) => fetchRegionGenreMixSongs(g.name, g.slug, region, taxonomy, chartBundle, 55))
    );
    builtGenreResults.push(...waveOut);
  }

  const topArtistsList = await getTopArtists(false, region).catch(() => [] as any[]);

  // Build set of verified charting & popular artist keys in this country
  const establishedArtistKeys = new Set<string>();
  for (const a of topArtistsList) {
    const k = compactArtistKey(a?.name);
    if (k) establishedArtistKeys.add(k);
  }
  for (const s of [
    ...chartBundle.appleOfficialStreaming,
    ...chartBundle.dailyStreaming,
    ...chartBundle.weeklyStreaming.slice(0, 60),
  ]) {
    const k = compactArtistKey(extractPrimaryArtistName(s.artist));
    if (k) establishedArtistKeys.add(k);
  }

  const usedShowcaseCovers = new Set<string>();
  const currentYear = new Date().getFullYear();

  // 1. Popular Right Now (70 songs) FIRST so #1 charting tracks are never displaced by mix covers!
  const appleSongKeySet = new Set(
    chartBundle.appleOfficialStreaming.map(
      (s) => `${normalizeSongTitle(s.title)}::${compactArtistKey(extractPrimaryArtistName(s.artist))}`
    )
  );
  const topArtistKeySet = new Set(
    topArtistsList.map((a: any) => compactArtistKey(a?.name)).filter(Boolean)
  );

  const rawPopularCandidates = [
    ...chartBundle.dailyStreaming,
    ...chartBundle.appleOfficialStreaming,
    ...(builtGenreResults[0]?.songs || []).slice(0, 30),
  ];

  const scoredPopular = rawPopularCandidates.map((s, idx) => {
    const pKey = compactArtistKey(extractPrimaryArtistName(s.artist));
    const sKey = `${normalizeSongTitle(s.title)}::${pKey}`;
    const fans = l1Cache.get<number>(`artist_fans_v5_${pKey}`) || 0;
    const onBothCharts = appleSongKeySet.has(sKey);
    const isMajorPopular = topArtistKeySet.has(pKey) || fans >= 1500;
    let priority = 1000 - idx * 4;
    if (idx < 6 && onBothCharts) priority += 460;
    else if (isMajorPopular && onBothCharts) priority += 360;
    else if (isMajorPopular) priority += 240;
    else if (fans > 0 && fans < 600 && idx >= 6) priority -= 260;
    return { song: s, pKey, fans, isMajorPopular, priority };
  });
  scoredPopular.sort((a, b) => b.priority - a.priority);

  const microActSeen = new Set<string>();
  const filteredPopularPool: Song[] = [];
  for (const item of scoredPopular) {
    if (!item.isMajorPopular && item.fans < 1000) {
      if (microActSeen.has(item.pKey)) continue;
      microActSeen.add(item.pKey);
    }
    filteredPopularPool.push(item.song);
  }

  const popular = curateCleanTrackList(filteredPopularPool, 2, 70);
  for (const s of popular.slice(0, 5)) {
    if (s.coverUrl) usedShowcaseCovers.add(s.coverUrl);
  }

  // 2. Fresh Finds / Best New Songs (65 songs): Official recent releases (<= 330 days), ranking charting & popular artists first!
  const recentCutoffMs = Date.now() - 330 * 24 * 60 * 60 * 1000;
  const topDailySongKeys = new Set(
    popular
      .slice(0, 40)
      .map(
        (s) =>
          `${normalizeSongTitle(s.title)}::${compactArtistKey(extractPrimaryArtistName(s.artist))}`
      )
  );
  const officialChartTrackKeys = new Set(
    [...chartBundle.appleOfficialStreaming, ...chartBundle.recentStoreTracks.slice(0, 40)].map(
      (s) =>
        `${normalizeSongTitle(s.title)}::${compactArtistKey(extractPrimaryArtistName(s.artist))}`
    )
  );

  const allDatedTracks = [
    ...chartBundle.appleOfficialStreaming,
    ...chartBundle.dailyStreaming,
    ...chartBundle.recentStoreTracks,
    ...builtGenreResults.flatMap((r) => r.datedTracks),
  ].filter((s) => {
    if (!s.releaseDate) return false;
    const ts = Date.parse(s.releaseDate);
    if (isNaN(ts) || ts < recentCutoffMs || ts > Date.now() + 7 * 86400000) return false;
    if (COMPILATION_ALBUM_REGEX.test(`${s.title} ${s.album || ""}`)) return false;
    if (
      /\b(?:remaster|remastered|anniversary|from the vault|deluxe|re-recorded)\b/i.test(
        `${s.title} ${s.album || ""}`
      )
    ) {
      return false;
    }
    const pKey = compactArtistKey(extractPrimaryArtistName(s.artist));
    const sKey = `${normalizeSongTitle(s.title)}::${pKey}`;
    if (HOLIDAY_CAROL_REGEX.test(s.title) && !topDailySongKeys.has(sKey)) return false;
    return true;
  });

  allDatedTracks.sort((a, b) => {
    const pA = compactArtistKey(extractPrimaryArtistName(a.artist));
    const pB = compactArtistKey(extractPrimaryArtistName(b.artist));
    const kA = `${normalizeSongTitle(a.title)}::${pA}`;
    const kB = `${normalizeSongTitle(b.title)}::${pB}`;
    const tierA =
      topDailySongKeys.has(kA)
        ? 3
        : officialChartTrackKeys.has(kA) || establishedArtistKeys.has(pA)
          ? 2
          : 1;
    const tierB =
      topDailySongKeys.has(kB)
        ? 3
        : officialChartTrackKeys.has(kB) || establishedArtistKeys.has(pB)
          ? 2
          : 1;
    if (tierA !== tierB) return tierB - tierA;
    return (Date.parse(b.releaseDate || "") || 0) - (Date.parse(a.releaseDate || "") || 0);
  });

  const new_releases = curateCleanTrackList(
    allDatedTracks,
    2,
    65,
    undefined,
    usedShowcaseCovers
  );
  for (const s of new_releases.slice(0, 5)) {
    if (s.coverUrl) usedShowcaseCovers.add(s.coverUrl);
  }

  // 3. Recommended (70 songs): Popular country weekly hits + genre mixes with unique covers
  const excludeTopKeys = new Set<string>();
  for (const s of [...popular.slice(0, 35), ...new_releases.slice(0, 30)]) {
    const k = `${normalizeSongTitle(s.title)}::${compactArtistKey(
      extractPrimaryArtistName(s.artist)
    )}`;
    if (k) excludeTopKeys.add(k);
  }

  const rawMixSongLists = selectedGenres.map((_, idx) => builtGenreResults[idx]?.songs || []);
  const recSources = [chartBundle.weeklyStreaming, ...rawMixSongLists];
  const recInterleaved: Song[] = [];
  const maxRec = Math.max(0, ...recSources.map((s) => s.length));
  for (let i = 0; i < maxRec; i++) {
    for (const src of recSources) {
      if (i < src.length) recInterleaved.push(src[i]);
    }
  }
  const recommended = curateCleanTrackList(
    recInterleaved,
    2,
    70,
    excludeTopKeys,
    usedShowcaseCovers
  );
  for (const s of recommended.slice(0, 5)) {
    if (s.coverUrl) usedShowcaseCovers.add(s.coverUrl);
  }

  // 4. Made For You Mixes (8 mixes x 55 songs): Assign distinct cover art that never duplicates Popular/Fresh/Recommended top 5!
  const mixes = selectedGenres.map((g, idx) => {
    const mixSongs = builtGenreResults[idx]?.songs || [];
    const isLocalSlot = g.slug === "opm" || /pilipino/i.test(g.name);
    const displayGenre = isLocalSlot && cc !== "PH" ? `${region.countryName} Hits` : g.name;
    const displayTitle = `${displayGenre} Mix`;
    const displayDesc =
      isLocalSlot && cc !== "PH"
        ? `Chartbusters and local favorites across ${region.countryName}`
        : g.description || `${displayGenre} essentials`;

    const uniqueCoverSong =
      mixSongs.find((s) => {
        if (!s.coverUrl || usedShowcaseCovers.has(s.coverUrl)) return false;
        const yr = parseInt((s.releaseDate || "").slice(0, 4), 10);
        return !yr || yr >= currentYear - 8;
      }) ||
      mixSongs.find((s) => s.coverUrl && !usedShowcaseCovers.has(s.coverUrl)) ||
      mixSongs[0];
    const topCover = uniqueCoverSong?.coverUrl || g.coverUrl || "";
    if (topCover) usedShowcaseCovers.add(topCover);

    if (cc === "PH" && topCover && g.coverUrl !== topCover) {
      db.update(genres).set({ coverUrl: topCover }).where(eq(genres.id, g.id)).catch(() => {});
    }

    return {
      id: `mix_${g.slug}`,
      title: displayTitle,
      genre: displayGenre,
      description: displayDesc,
      cover: topCover,
      songs: mixSongs,
    };
  });

  const result = {
    region: { countryCode: region.countryCode, countryName: region.countryName },
    popular,
    recommended,
    new_releases,
    mixes,
    top_artists: topArtistsList,
  };

  try {
    await db
      .insert(feedCache)
      .values({ id: cacheId, mixes: result, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: feedCache.id,
        set: { mixes: result, updatedAt: new Date() },
      });
  } catch {}

  l1Cache.set(cacheId, result, 1800);
  return result;
}

export async function getHomeFeed(
  refresh = false,
  regionInput?: Partial<RegionInfo> | string
): Promise<any> {
  const region = normalizeRegion(regionInput);
  const cacheId = `home_feed_full_v18:${region.countryCode}`;

  if (!refresh) {
    const cachedL1 = l1Cache.get<any>(cacheId);
    if (cachedL1 && cachedL1.popular?.length >= 35) return cachedL1;

    try {
      const dbFeed = await db.query.feedCache.findFirst({ where: eq(feedCache.id, cacheId) });
      const stored = dbFeed?.mixes as any;
      if (stored && Array.isArray(stored.popular) && stored.popular.length >= 35) {
        l1Cache.set(cacheId, stored, 1800);
        const ageMs = dbFeed?.updatedAt ? Date.now() - new Date(dbFeed.updatedAt).getTime() : 0;
        if (ageMs > 30 * 60 * 1000 && !homeFeedRefreshPromises.has(cacheId)) {
          const bg = buildFreshHomeFeed(region)
            .catch(() => null)
            .finally(() => homeFeedRefreshPromises.delete(cacheId));
          homeFeedRefreshPromises.set(cacheId, bg);
        }
        return stored;
      }
    } catch {}
  }

  const existing = homeFeedRefreshPromises.get(cacheId);
  if (existing) return existing;

  const fresh = buildFreshHomeFeed(region).finally(() => homeFeedRefreshPromises.delete(cacheId));
  homeFeedRefreshPromises.set(cacheId, fresh);
  return fresh;
}

// ==================== REGION-SCOPED DYNAMIC TOP ARTISTS ====================
const inFlightTopArtists = new Map<string, Promise<any[]>>();

export async function getTopArtists(
  forceRefresh = false,
  regionInput?: Partial<RegionInfo> | string
): Promise<any[]> {
  const region = normalizeRegion(regionInput);
  const cc = region.countryCode;
  const cacheId = `top_artists_v14:${cc}`;
  const cached = l1Cache.get<any[]>(cacheId);
  if (!forceRefresh && cached && cached.length > 0) return cached;

  if (!forceRefresh) {
    try {
      const dbTop = await db.query.topArtistsCache.findFirst({
        where: eq(topArtistsCache.id, cacheId),
      });
      if (dbTop?.artists && Array.isArray(dbTop.artists) && dbTop.artists.length > 0) {
        const list = dbTop.artists as any[];
        l1Cache.set(cacheId, list, 3600);
        for (const a of list) {
          const k = compactArtistKey(a?.name);
          const img = a?.coverUrl || a?.image;
          if (k && img) l1Cache.set(`artist_official_img_v5_${cc}_${k}`, img, 86400);
          if (k && typeof a?.nb_fan === "number" && a.nb_fan > 0) {
            l1Cache.set(`artist_fans_v5_${k}`, a.nb_fan, 3600);
          }
        }
        return list;
      }
    } catch {}
  }

  const active = inFlightTopArtists.get(cacheId);
  if (active && !forceRefresh) return active;

  const computePromise = (async (): Promise<any[]> => {
    try {
      const [chartBundle, globalChartArtists] = await Promise.all([
      fetchCountryStreamingCharts(region),
      deezerGet("https://api.deezer.com/chart/0/artists", {
        params: { limit: 80 },
        timeout: 4200,
      }).catch(() => null),
    ]);

    const candidateMap = new Map<
      string,
      { name: string; genre: string; image: string; localHits: number; globalHits: number }
    >();

    const upsertCandidate = (name?: string, hits = 1, isLocal = true, genre = "", image = "") => {
      if (!name) return;
      const primary = extractPrimaryArtistName(name);
      const key = compactArtistKey(primary);
      if (
        !key ||
        key.length < 2 ||
        /various|soundtrack|karaoke|cast|ensemble|tribute|orchestra|instrumental|children|marine band/i.test(primary)
      ) {
        return;
      }
      const prev = candidateMap.get(key);
      if (prev) {
        if (isLocal) prev.localHits += hits;
        else prev.globalHits += hits;
        if (!prev.image && image) prev.image = image;
        if (!prev.genre && genre) prev.genre = genre;
      } else {
        candidateMap.set(key, {
          name: primary,
          genre: genre || (cc === "PH" && isLocal ? "OPM / Pop" : "Pop"),
          image,
          localHits: isLocal ? hits : 0,
          globalHits: isLocal ? 0 : hits,
        });
      }
    };

    for (const r of chartBundle.rawArtistsRanking) {
      upsertCandidate(r.name, r.hits * 2, true);
    }
    for (const s of chartBundle.dailyStreaming) {
      upsertCandidate(s.artist, 2, true, s.genre, s.coverUrl);
    }
    for (const s of chartBundle.weeklyStreaming) {
      upsertCandidate(s.artist, 1, true, s.genre, s.coverUrl);
    }
    for (const a of globalChartArtists?.data?.data || []) {
      const portrait = a.picture_xl || a.picture_big || a.picture_medium || "";
      if (a?.name && isValidDeezerArtistPortrait(portrait)) {
        l1Cache.set(`artist_img_v4_${compactArtistKey(a.name)}`, portrait, 86400);
      }
      upsertCandidate(a.name, 1, false, "Pop", portrait);
    }

    const topCandidates = Array.from(candidateMap.values())
      .sort((a, b) => b.localHits * 4 + b.globalHits - (a.localHits * 4 + a.globalHits))
      .slice(0, 60);

    const resolved: any[] = [];
    for (let i = 0; i < topCandidates.length; i += 6) {
      const batch = topCandidates.slice(i, i + 6);
      const batchOut = await Promise.all(
        batch.map(async (art) => {
          const photo = await resolveArtistImage(art.name, cc);
          const compact = compactArtistKey(art.name) || art.name.toLowerCase();
          let fans = l1Cache.get<number>(`artist_fans_v5_${compact}`);
          if (typeof fans !== "number") fans = await getDynamicArtistFans(art.name);
          const stats = computeArtistMonthlyListeners(art.name, fans);
          const cleanImg = (photo || art.image || "").replace(/\/\d+x\d+bb\./, "/600x600bb.");
          const hitWeight = fans >= 2500 ? Math.min(art.localHits, 14) : Math.min(art.localHits, 3) * 0.35;
          const compositeScore = Math.round(hitWeight * 8_000_000 + Math.min(fans, 90_000_000) * 0.45);
          return {
            name: art.name,
            genre: art.genre,
            image: cleanImg,
            coverUrl: cleanImg,
            monthlyListeners: stats.monthlyListeners,
            listenersFormatted: stats.listenersFormatted,
            listeners: stats.listenersFormatted,
            nb_fan: fans,
            localHits: art.localHits,
            compositeScore,
          };
        })
      );
      resolved.push(...batchOut);
    }

    const validArtists = resolved
      .filter((c) => Boolean(c.coverUrl) && (c.nb_fan >= 1500 || (c.localHits >= 4 && c.nb_fan >= 300)))
      .sort((a, b) => b.compositeScore - a.compositeScore)
      .map((art, idx) => ({ ...art, rank: idx + 1 }));

      if (validArtists.length > 0) {
        db.insert(topArtistsCache)
          .values({ id: cacheId, artists: validArtists, updatedAt: new Date() })
          .onConflictDoUpdate({
            target: topArtistsCache.id,
            set: { artists: validArtists, updatedAt: new Date() },
          })
          .catch(() => {});
        l1Cache.set(cacheId, validArtists, 3600);
      }
      return validArtists;
    } catch {
      return [];
    }
  })().finally(() => {
    inFlightTopArtists.delete(cacheId);
  });

  inFlightTopArtists.set(cacheId, computePromise);
  return computePromise;
}

export async function searchArtistsCatalog(
  query: string,
  limit = 24,
  regionInput?: Partial<RegionInfo> | string
): Promise<any[]> {
  const region = normalizeRegion(regionInput);
  const cc = region.countryCode;
  const cleanQuery = (query || "").trim();
  if (!cleanQuery) return getTopArtists(false, region);

  const normQuery = normalizeArtistKey(cleanQuery);
  const compactQuery = compactArtistKey(cleanQuery);
  const cacheKey = `artist_catalog_search_v4_${cc}_${compactQuery || normQuery}_${limit}`;
  const cached = l1Cache.get<any[]>(cacheKey);
  if (cached) return cached;

  try {
    const [topArtists, dzRes, itunesRes] = await Promise.all([
      getTopArtists(false, region).catch(() => []),
      deezerGet("https://api.deezer.com/search/artist", {
        params: { q: cleanQuery, limit: 15 },
        timeout: 3500,
      }).catch(() => ({ data: { data: [] } })),
      itunesSearchGet(
        { term: cleanQuery, country: cc, media: "music", entity: "musicArtist", limit: 10 },
        3500
      ).catch(() => ({ data: { results: [] } })),
    ]);

    const isCollab = (str: string) =>
      !/^\S+&\S+$/.test(str.trim()) && /,\s*|\s+(?:&|\bfeat\.?|\bft\.?|\bwith\b|\bx\b)\s+/i.test(str);

    const scoreName = (candidateName: string, genre = ""): number => {
      const cNorm = normalizeArtistKey(candidateName);
      const cCompact = compactArtistKey(candidateName);
      if (!cNorm) return 0;
      if (cNorm === normQuery || (compactQuery.length >= 3 && cCompact === compactQuery)) return 5000;
      if (cNorm.startsWith(normQuery) || (compactQuery.length >= 3 && cCompact.startsWith(compactQuery)))
        return 3000;
      if (cNorm.includes(normQuery) || (compactQuery.length >= 3 && cCompact.includes(compactQuery)))
        return 1800;
      if ((genre || "").toLowerCase().includes(normQuery)) return 1000;
      return 0;
    };

    const mergedMap = new Map<
      string,
      { name: string; genre: string; image: string; nb_fan: number; rank?: number; relevance: number }
    >();

    for (const art of topArtists) {
      const rel = scoreName(art.name, art.genre);
      if (rel > 0) {
        mergedMap.set(compactArtistKey(art.name) || art.name.toLowerCase(), {
          name: art.name,
          genre: art.genre || "",
          image: art.image || art.coverUrl || "",
          nb_fan: art.nb_fan || 0,
          rank: art.rank,
          relevance: rel + 500,
        });
      }
    }

    for (const da of dzRes.data?.data || []) {
      const name = (da.name || "").trim();
      if (!name || isCollab(name) || /various|soundtrack|karaoke|tribute|instrumental/i.test(name))
        continue;
      const rel = scoreName(name);
      if (rel <= 0) continue;
      const key = compactArtistKey(name) || name.toLowerCase();
      const rawImg = da.picture_xl || da.picture_big || da.picture_medium || "";
      const validImg = isValidDeezerArtistPortrait(rawImg) ? rawImg : "";
      const existing = mergedMap.get(key);
      if (existing) {
        if ((da.nb_fan || 0) > existing.nb_fan) existing.nb_fan = da.nb_fan || 0;
        if (!existing.image && validImg) existing.image = validImg;
        if (rel > existing.relevance) existing.relevance = rel;
      } else {
        mergedMap.set(key, { name, genre: "", image: validImg, nb_fan: da.nb_fan || 0, relevance: rel });
      }
    }

    for (const ia of itunesRes.data?.results || []) {
      const name = (ia.artistName || "").trim();
      if (!name || isCollab(name) || /various|soundtrack|karaoke|tribute|instrumental/i.test(name))
        continue;
      const genre = ia.primaryGenreName || "";
      const rel = scoreName(name, genre);
      if (rel <= 0) continue;
      const key = compactArtistKey(name) || name.toLowerCase();
      const existing = mergedMap.get(key);
      if (existing) {
        if (!existing.genre && genre) existing.genre = genre;
      } else {
        mergedMap.set(key, { name, genre, image: "", nb_fan: 0, relevance: rel });
      }
    }

    const candidates = Array.from(mergedMap.values())
      .sort((a, b) => (b.relevance !== a.relevance ? b.relevance - a.relevance : b.nb_fan - a.nb_fan))
      .slice(0, limit);

    const resolved = await Promise.all(
      candidates.map(async (c, idx) => {
        let img = c.image;
        let fans = c.nb_fan;
        if (!img) img = await resolveArtistImage(c.name, cc);
        if (fans <= 0) {
          fans =
            l1Cache.get<number>(`artist_fans_v5_${compactArtistKey(c.name)}`) ??
            (await getDynamicArtistFans(c.name));
        }
        const stats = computeArtistMonthlyListeners(c.name, fans);
        return {
          name: c.name,
          genre: c.genre || undefined,
          image: img,
          coverUrl: img,
          nb_fan: fans,
          monthlyListeners: stats.monthlyListeners,
          listenersFormatted: stats.listenersFormatted,
          listeners: stats.listenersFormatted,
          rank: c.rank || idx + 1,
        };
      })
    );

    l1Cache.set(cacheKey, resolved, 300);
    return resolved;
  } catch {
    return [];
  }
}

// ==================== 2-STAGE PARALLEL ARTIST PROFILE + UNIVERSAL HOMONYM GUARD ====================
const inFlightArtistDetails = new Map<string, Promise<any>>();

async function computeArtistDetailsFresh(
  name: string,
  countryCode: string,
  cacheKey: string
): Promise<any> {
  const cleanName = name.toLowerCase().trim();
  const targetCompact = compactArtistKey(name) || cleanName;
  const cc = (countryCode || "PH").toUpperCase();

  try {
    const [dzArtistRes, itunesArtistRes, itunesSongsRes, dbTracks] = await Promise.all([
      deezerGet("https://api.deezer.com/search/artist", {
        params: { q: name, limit: 12 },
        timeout: 3000,
      }).catch(() => ({ data: { data: [] } })),
      itunesSearchGet(
        { term: name, country: cc, media: "music", entity: "musicArtist", limit: 8 },
        3000
      ).catch(() => ({ data: { results: [] } })),
      itunesSearchGet(
        { term: name, country: cc, media: "music", entity: "song", limit: 100 },
        3200
      ).catch(() => ({ data: { results: [] } })),
      db.query.songs
        .findMany({ where: sql`LOWER(${songs.artist}) = ${cleanName}`, limit: 50 })
        .catch(() => [] as any[]),
    ]);

    const storeRawSongs: any[] = itunesSongsRes.data?.results || [];
    const dbNormTitles = new Set(
      dbTracks.map((t: any) => normalizeSongTitle(String(t?.title || ""))).filter(Boolean)
    );

    // 1. Score every candidate Apple Music artistId to lock onto the SINGLE true regional artist!
    const appleIdScores = new Map<number, number>();
    const artistIdGenreMap = new Map<number, string>();
    const artistIdNameMap = new Map<number, string>();

    const knownOfficialId = officialRegionalArtistIds.get(`${cc}:${targetCompact}`);
    if (knownOfficialId) {
      appleIdScores.set(knownOfficialId, 6000);
    }

    for (const [idx, a] of (itunesArtistRes.data?.results || []).entries()) {
      const aid = Number(a?.artistId || 0);
      if (!aid || !isSingleArtistNameMatch(a.artistName || "", name)) continue;
      let sc = Math.max(40, 220 - idx * 30);
      if (String(a.artistName || "").trim() === name.trim()) sc += 140;
      if (cc === "PH" && /pilipino|opm|tagalog/i.test(String(a.primaryGenreName || ""))) sc += 450;
      appleIdScores.set(aid, (appleIdScores.get(aid) || 0) + sc);
      if (a.primaryGenreName) artistIdGenreMap.set(aid, a.primaryGenreName);
      if (a.artistName) artistIdNameMap.set(aid, a.artistName);
    }

    for (const [idx, s] of storeRawSongs.entries()) {
      const aid = Number(s?.artistId || 0);
      if (!aid || !isPrimaryArtistMatch(s.artistName || "", name)) continue;
      let sc = Math.max(80, 700 - idx * 14);
      const normT = normalizeSongTitle(s.trackName || "");
      if (normT && dbNormTitles.has(normT)) sc += 3200;
      if (String(extractPrimaryArtistName(s.artistName || "")).trim() === name.trim()) sc += 120;
      if (cc === "PH" && /pilipino|opm|tagalog/i.test(String(s.primaryGenreName || ""))) sc += 450;
      appleIdScores.set(aid, (appleIdScores.get(aid) || 0) + sc);
      if (s.primaryGenreName && !artistIdGenreMap.has(aid)) {
        artistIdGenreMap.set(aid, s.primaryGenreName);
      }
      if (s.artistName && !artistIdNameMap.has(aid)) {
        artistIdNameMap.set(aid, extractPrimaryArtistName(s.artistName));
      }
    }

    const rankedAppleIds = Array.from(appleIdScores.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([aid]) => aid);

    const primaryAppleArtistId = rankedAppleIds[0] || 0;
    // Only test at most 1 runner-up Apple ID to check if it's a split label profile of the SAME artist
    const lookupIds = rankedAppleIds.slice(0, 2);

    const dzMatches: any[] = (dzArtistRes.data?.data || []).filter((a: any) =>
      isSingleArtistNameMatch(a.name || "", name)
    );
    const maxDzFans = Math.max(0, ...dzMatches.map((a) => a.nb_fan || 0));

    const candidateDzProfiles = dzMatches
      .filter((a) => (maxDzFans < 50 ? true : (a.nb_fan || 0) >= Math.max(20, maxDzFans * 0.03)))
      .sort((a, b) => (b.nb_fan || 0) - (a.nb_fan || 0))
      .slice(0, 2);

    const imposterDzProfiles =
      maxDzFans >= 50
        ? dzMatches.filter((a) => (a.nb_fan || 0) < Math.max(20, maxDzFans * 0.02)).slice(0, 2)
        : [];

    const [dzProfileTrackLists, imposterDzTrackLists, idLookups] = await Promise.all([
      Promise.all(
        candidateDzProfiles.map((p) =>
          deezerGet(`https://api.deezer.com/artist/${p.id}/top`, {
            params: { limit: 80 },
            timeout: 3000,
          })
            .then((r) => ({ profile: p, tracks: r.data?.data || [] }))
            .catch(() => ({ profile: p, tracks: [] }))
        )
      ),
      Promise.all(
        imposterDzProfiles.map((p) =>
          deezerGet(`https://api.deezer.com/artist/${p.id}/top`, {
            params: { limit: 25 },
            timeout: 2200,
          })
            .then((r) => r.data?.data || [])
            .catch(() => [])
        )
      ),
      Promise.all(
        lookupIds.map(async (aid) => {
          const lRes = await fastHttp
            .get("https://itunes.apple.com/lookup", {
              params: { id: aid, country: cc, entity: "song", limit: 200 },
              timeout: 3500,
            })
            .catch(() => ({ data: { results: [] } }));
          return {
            artistId: aid,
            tracks: (lRes.data?.results || []).filter((r: any) => r.wrapperType === "track"),
          };
        })
      ),
    ]);

    // 2. Build canonical Apple catalog strictly from primaryAppleArtistId (never merging homonym strangers!)
    const verifiedArtistIds = new Set<number>();
    const blacklistedArtistIds = new Set<number>();
    const appleCanonicalTitles = new Set<string>();

    const primaryLookup = idLookups.find((x) => x.artistId === primaryAppleArtistId);
    if (primaryAppleArtistId > 0) {
      verifiedArtistIds.add(primaryAppleArtistId);
      registerOfficialRegionalArtistId(cc, artistIdNameMap.get(primaryAppleArtistId) || name, primaryAppleArtistId);
      for (const r of primaryLookup?.tracks || []) {
        const meta = `${r.trackName || ""} ${r.artistName || ""} ${r.collectionName || ""}`;
        if (SPAM_KEYWORDS_REGEX.test(meta)) continue;
        const normT = normalizeSongTitle(r.trackName || "");
        if (normT) appleCanonicalTitles.add(normT);
      }
      for (const s of storeRawSongs) {
        if (Number(s?.artistId) === primaryAppleArtistId) {
          const normT = normalizeSongTitle(s.trackName || "");
          if (normT) appleCanonicalTitles.add(normT);
        }
      }
    }

    // Runner-up Apple ID is ONLY accepted if it shares >= 2 exact normalized song titles with primaryAppleArtistId!
    for (const { artistId, tracks } of idLookups) {
      if (artistId === primaryAppleArtistId) continue;
      let sharedWithPrimary = 0;
      for (const r of tracks) {
        const normT = normalizeSongTitle(r.trackName || "");
        if (normT && appleCanonicalTitles.has(normT)) sharedWithPrimary++;
      }
      if (sharedWithPrimary >= 2) {
        verifiedArtistIds.add(artistId);
        for (const r of tracks) {
          const normT = normalizeSongTitle(r.trackName || "");
          if (normT) appleCanonicalTitles.add(normT);
        }
      } else {
        blacklistedArtistIds.add(artistId);
      }
    }

    // Blacklist any other homonym artistIds seen in storeRawSongs or itunesArtistRes
    for (const aid of appleIdScores.keys()) {
      if (!verifiedArtistIds.has(aid)) blacklistedArtistIds.add(aid);
    }

    // 3. Universal Cross-Catalog Homonym Guard for Deezer Profiles!
    // Rejects collided Deezer homonym buckets (e.g., SHEAN where 1 OPM track collided onto a 25-track French rapper profile)
    const verifiedDzEntries: Array<{ profile: any; tracks: any[] }> = [];
    const collidedDzTracks: any[][] = [];

    for (const entry of dzProfileTrackLists) {
      const validDzTracks = (entry.tracks || []).filter(
        (dt: any) =>
          dt?.title &&
          !SPAM_KEYWORDS_REGEX.test(`${dt.title} ${dt.artist?.name || ""} ${dt.album?.title || ""}`)
      );

      if (appleCanonicalTitles.size === 0) {
        if (verifiedDzEntries.length === 0) verifiedDzEntries.push(entry);
        continue;
      }

      let overlapCount = 0;
      for (const dt of validDzTracks) {
        const normT = normalizeSongTitle(dt.title);
        if (normT && appleCanonicalTitles.has(normT)) overlapCount++;
      }

      const overlapRatio = validDzTracks.length > 0 ? overlapCount / validDzTracks.length : 0;
      const nbAlbum = Number(entry.profile?.nb_album || 0);
      const isSameArtistOnDeezer =
        (overlapCount >= 3 && overlapRatio >= 0.30) ||
        (appleCanonicalTitles.size <= 3 &&
          overlapCount >= 1 &&
          overlapRatio >= 0.65 &&
          nbAlbum <= appleCanonicalTitles.size + 2);

      if (isSameArtistOnDeezer) {
        verifiedDzEntries.push(entry);
      } else {
        collidedDzTracks.push(validDzTracks);
      }
    }

    const verifiedDzProfiles = verifiedDzEntries.map((e) => e.profile);
    const primaryDzProfile = verifiedDzProfiles[0] || null;

    const relatedDzRes = primaryDzProfile?.id
      ? await deezerGet(`https://api.deezer.com/artist/${primaryDzProfile.id}/related`, {
          params: { limit: 8 },
          timeout: 2400,
        })
          .then((r) => r.data?.data || [])
          .catch(() => [])
      : [];

    const deezerVerifiedTitles = new Set<string>();
    const deezerTitleRank = new Map<string, number>();
    const deezerSongs: Song[] = [];

    for (const { profile, tracks } of verifiedDzEntries) {
      const profileIdNum = Number(profile.id || 0);
      tracks.forEach((dt: any, idx: number) => {
        if (!dt?.title) return;
        if (SPAM_KEYWORDS_REGEX.test(`${dt.title} ${dt.artist?.name || ""} ${dt.album?.title || ""}`))
          return;

        const contributors: any[] = Array.isArray(dt.contributors) ? dt.contributors : [];
        const contribNames: string[] = contributors.map((c: any) => c?.name).filter(Boolean);
        const hasVerifiedId =
          (profileIdNum > 0 && Number(dt.artist?.id || 0) === profileIdNum) ||
          (profileIdNum > 0 && contributors.some((c: any) => Number(c?.id || 0) === profileIdNum));

        let artistDisplay = dt.artist?.name || profile.name || name;
        if (contribNames.length > 1 && !isStrictArtistMatch(artistDisplay, name, dt.title)) {
          artistDisplay = contribNames.join(", ");
        } else if (!isStrictArtistMatch(artistDisplay, name, dt.title)) {
          if (!hasVerifiedId) return;
          artistDisplay = `${artistDisplay}, ${profile.name || name}`;
        }

        const normT = normalizeSongTitle(dt.title);
        if (!normT) return;

        // If Apple canonical catalog is small (< 15 tracks) and primary-artist solo track isn't in Apple catalog, skip stray homonym single
        if (
          appleCanonicalTitles.size > 0 &&
          appleCanonicalTitles.size < 15 &&
          isPrimaryArtistMatch(artistDisplay, name) &&
          !appleCanonicalTitles.has(normT)
        ) {
          return;
        }

        deezerVerifiedTitles.add(normT);
        if (!deezerTitleRank.has(normT)) deezerTitleRank.set(normT, idx);
        deezerSongs.push({ ...normalizeDeezerTrack(dt), artist: artistDisplay });
      });
    }

    const imposterTrackTitles = new Set<string>();
    for (const impTracks of [...imposterDzTrackLists, ...collidedDzTracks]) {
      for (const it of impTracks) {
        const normT = normalizeSongTitle(it?.title || "");
        if (normT && !appleCanonicalTitles.has(normT) && !deezerVerifiedTitles.has(normT)) {
          imposterTrackTitles.add(normT);
        }
      }
    }

    const trackPool: Array<{ song: Song; popularityScore: number; releaseQuality: number }> = [];
    const seenItunesIds = new Set<string>();

    const addItunesRawTrack = (r: any, baseScore: number, fromLookup: boolean) => {
      if (!r?.trackId) return;
      const tid = String(r.trackId);
      const aid = Number(r.artistId || 0);
      if (aid && blacklistedArtistIds.has(aid)) return;
      const normalized = normalizeItunesTrack(r);
      if (
        SPAM_KEYWORDS_REGEX.test(`${normalized.title} ${normalized.artist} ${normalized.album || ""}`)
      ) {
        return;
      }
      const normTitle = normalizeSongTitle(normalized.title);
      if (!normTitle || imposterTrackTitles.has(normTitle)) return;
      if (!isStrictArtistMatch(normalized.artist, name, normalized.title)) return;

      // Primary-artist tracks MUST belong to verifiedArtistIds when Apple profile exists
      if (
        verifiedArtistIds.size > 0 &&
        isPrimaryArtistMatch(normalized.artist, name) &&
        (!aid || !verifiedArtistIds.has(aid)) &&
        !appleCanonicalTitles.has(normTitle)
      ) {
        return;
      }

      // Featured collaborations from text search must either be verified or high-confidence regional tracks
      if (!fromLookup && !isPrimaryArtistMatch(normalized.artist, name)) {
        if (verifiedArtistIds.size > 0 && appleCanonicalTitles.size <= 3 && !appleCanonicalTitles.has(normTitle)) {
          return;
        }
        if (!deezerVerifiedTitles.has(normTitle) && baseScore < 450) {
          return;
        }
      }

      if (seenItunesIds.has(tid)) return;
      seenItunesIds.add(tid);

      let score = baseScore;
      if (isPrimaryArtistMatch(normalized.artist, name)) score += 450;
      if (deezerVerifiedTitles.has(normTitle)) {
        score += Math.max(200, 1200 - (deezerTitleRank.get(normTitle) ?? 50) * 15);
      }
      if (VARIANT_VERSION_REGEX.test(normalized.title)) score -= 260;

      trackPool.push({
        song: normalized,
        popularityScore: score,
        releaseQuality: computeTrackReleaseQuality(normalized),
      });
    };

    for (const { artistId, tracks } of idLookups) {
      if (verifiedArtistIds.has(artistId)) {
        tracks.forEach((r: any, idx: number) =>
          addItunesRawTrack(r, Math.max(300, 880 - idx * 4), true)
        );
      }
    }
    storeRawSongs.forEach((r, idx) => addItunesRawTrack(r, Math.max(350, 920 - idx * 10), false));

    deezerSongs.forEach((ds, idx) => {
      if (SPAM_KEYWORDS_REGEX.test(`${ds.title} ${ds.artist} ${ds.album || ""}`)) return;
      const normTitle = normalizeSongTitle(ds.title);
      if (!normTitle || imposterTrackTitles.has(normTitle)) return;
      if (!isStrictArtistMatch(ds.artist, name, ds.title)) return;
      let score = Math.max(300, 1100 - idx * 14);
      if (isPrimaryArtistMatch(ds.artist, name)) score += 350;
      if (VARIANT_VERSION_REGEX.test(ds.title)) score -= 260;
      trackPool.push({
        song: ds,
        popularityScore: score,
        releaseQuality: computeTrackReleaseQuality(ds),
      });
    });

    for (const dt of dbTracks) {
      const s = dt as Song;
      if (SPAM_KEYWORDS_REGEX.test(`${s.title} ${s.artist} ${s.album || ""}`)) continue;
      if (!isStrictArtistMatch(s.artist, name, s.title)) continue;
      const normTitle = normalizeSongTitle(s.title);
      if (!normTitle || imposterTrackTitles.has(normTitle)) continue;
      if (appleCanonicalTitles.size > 0 && !appleCanonicalTitles.has(normTitle)) continue;
      trackPool.push({
        song: s,
        popularityScore: 650,
        releaseQuality: computeTrackReleaseQuality(s),
      });
    }

    // Strict Official Studio Filter: exclude non-official/alternate variant tracks (Live, Acoustic, Sped Up,
    // Slowed, Karaoke, Instrumental, Demo, Voice Memo, Remix, Cover) while keeping a safe fallback if an
    // artist exclusively has acoustic/live releases.
    const officialStudioPool = trackPool.filter(
      (item) => !isNonOfficialVariantTrack(item.song.title, item.song.album || "")
    );
    const activePool = officialStudioPool.length >= 3 ? officialStudioPool : trackPool;

    const deduped = new Map<string, { song: Song; popularityScore: number; releaseQuality: number }>();
    for (const item of activePool) {
      const key = normalizeSongTitle(item.song.title);
      if (!key) continue;
      const prev = deduped.get(key);
      if (!prev) {
        deduped.set(key, item);
      } else {
        const winner = item.releaseQuality > prev.releaseQuality ? item.song : prev.song;
        const fallbackCover = item.song.coverUrl || prev.song.coverUrl || "";
        deduped.set(key, {
          song: winner.coverUrl ? winner : { ...winner, coverUrl: fallbackCover },
          popularityScore: Math.max(prev.popularityScore, item.popularityScore),
          releaseQuality: Math.max(prev.releaseQuality, item.releaseQuality),
        });
      }
    }

    const verifiedTracks = Array.from(deduped.values())
      .sort((a, b) =>
        b.popularityScore !== a.popularityScore
          ? b.popularityScore - a.popularityScore
          : b.releaseQuality - a.releaseQuality
      )
      .map((x) => x.song);

    let bestCover = "";
    for (const p of verifiedDzProfiles) {
      const candidateImg = p.picture_xl || p.picture_big || p.picture_medium || "";
      if (isValidDeezerArtistPortrait(candidateImg)) {
        bestCover = candidateImg;
        break;
      }
    }
    if (!bestCover) {
      const trackCover = verifiedTracks.find((t) => t.coverUrl)?.coverUrl || "";
      bestCover = trackCover.replace(/\/\d+x\d+bb\./, "/600x600bb.");
    }

    const firstVerifiedId = Array.from(verifiedArtistIds)[0];
    const officialName =
      (firstVerifiedId ? artistIdNameMap.get(firstVerifiedId) : undefined) ||
      primaryDzProfile?.name ||
      extractPrimaryArtistName(verifiedTracks[0]?.artist) ||
      name;

    const resolvedGenre =
      (firstVerifiedId ? artistIdGenreMap.get(firstVerifiedId) : undefined) ||
      verifiedTracks[0]?.genre ||
      "";

    // 100% real verified Deezer nb_fan count (no fake/fallback fan numbers)
    const verifiedFans = primaryDzProfile?.nb_fan || (verifiedDzProfiles.length > 0 ? maxDzFans : 0);
    const stats = computeArtistMonthlyListeners(officialName, verifiedFans);

    const relatedArtists = (Array.isArray(relatedDzRes) ? relatedDzRes : [])
      .filter((ra: any) => ra?.name)
      .slice(0, 8)
      .map((ra: any) => {
        const raImg = ra.picture_xl || ra.picture_big || ra.picture_medium || "";
        return {
          name: ra.name,
          coverUrl: isValidDeezerArtistPortrait(raImg) ? raImg : "",
        };
      });

    const artistMeta = {
      name: officialName,
      bio: `${officialName} on Auravibe (${verifiedTracks.length} official ${
        verifiedTracks.length === 1 ? "track" : "tracks"
      }).`,
      image: bestCover,
      coverUrl: bestCover,
      nb_fan: stats.monthlyListeners,
      monthlyListeners: stats.monthlyListeners,
      listenersFormatted: stats.listenersFormatted,
      genre: resolvedGenre,
      related_artists: relatedArtists,
    };

    const result = { ...artistMeta, topTracks: verifiedTracks, albums: [] };

    if (verifiedTracks.length > 0) {
      l1Cache.set(cacheKey, result, 3600);
      if (bestCover) {
        l1Cache.set(
          `artist_official_img_v5_${cc}_${compactArtistKey(officialName) || targetCompact}`,
          bestCover,
          86400
        );
      }
      db.insert(artistCache)
        .values({
          nameKey: cacheKey,
          artistInfo: artistMeta as any,
          topTracks: verifiedTracks as any,
          albums: [] as any,
          expireAt: new Date(Date.now() + 12 * 60 * 60 * 1000),
        })
        .onConflictDoUpdate({
          target: artistCache.nameKey,
          set: {
            artistInfo: artistMeta as any,
            topTracks: verifiedTracks as any,
            albums: [] as any,
            expireAt: new Date(Date.now() + 12 * 60 * 60 * 1000),
          },
        })
        .catch(() => {});
    }

    return result;
  } catch {
    return {
      name,
      bio: "",
      image: "",
      coverUrl: "",
      topTracks: [],
      albums: [],
      nb_fan: 0,
      monthlyListeners: 0,
      listenersFormatted: "",
      genre: "",
      related_artists: [],
    };
  }
}

export async function getArtistDetails(
  rawName: string,
  regionInput?: Partial<RegionInfo> | string
): Promise<any> {
  const region = normalizeRegion(regionInput);
  let name = (rawName || "").trim();
  if (
    name &&
    !/^\S+&\S+$/.test(name) &&
    /,\s*|\s+(?:&|\bfeat\.?|\bft\.?|\bwith\b|\bx\b)\s+/i.test(name)
  ) {
    const primary = extractPrimaryArtistName(name);
    if (primary.length >= 2) name = primary;
  }
  const cleanName = name.toLowerCase().trim();
  const cacheKey = `artist_v12:${region.countryCode}:${compactArtistKey(cleanName) || cleanName}`;

  const cached = l1Cache.get<any>(cacheKey);
  if (cached && cached.topTracks?.length > 0) return cached;

  try {
    const dbRow = await db.query.artistCache.findFirst({ where: eq(artistCache.nameKey, cacheKey) });
    const cachedTracks = dbRow?.topTracks as Song[] | undefined;
    if (dbRow && Array.isArray(cachedTracks) && cachedTracks.length > 0) {
      const assembled = {
        ...(dbRow.artistInfo as any),
        topTracks: cachedTracks,
        albums: (dbRow.albums as any[]) || [],
      };
      l1Cache.set(cacheKey, assembled, 3600);
      if (dbRow.expireAt <= new Date() && !inFlightArtistDetails.has(cacheKey)) {
        const bg = computeArtistDetailsFresh(name, region.countryCode, cacheKey).finally(() =>
          inFlightArtistDetails.delete(cacheKey)
        );
        inFlightArtistDetails.set(cacheKey, bg);
      }
      return assembled;
    }
  } catch {}

  const existing = inFlightArtistDetails.get(cacheKey);
  if (existing) return existing;

  const fresh = computeArtistDetailsFresh(name, region.countryCode, cacheKey).finally(() =>
    inFlightArtistDetails.delete(cacheKey)
  );
  inFlightArtistDetails.set(cacheKey, fresh);
  return fresh;
}

// 100% Dynamic Background Pre-Warm (ALWAYS warms DEFAULT_REGION PH first even on Railway sin1/us cloud!)
let prewarmStarted = false;

export function startBackgroundCatalogPrewarm(): void {
  if (prewarmStarted) return;
  prewarmStarted = true;

  setTimeout(() => {
    void (async () => {
      try {
        // Wait for initial seed artwork pass so cloud datacenter IPs never burst Apple/Deezer concurrently
        try {
          const { waitForSeedArtworkDone } = await import("../db/seed.js");
          await waitForSeedArtworkDone();
        } catch {}

        const primaryRegion = DEFAULT_REGION; // Always warm PH first so live PH users get <50ms instant feeds!
        const feed = await getHomeFeed(false, primaryRegion).catch(() => null);
        const topList = await getTopArtists(false, primaryRegion).catch(() => [] as any[]);
        const localizedCats = await getLocalizedCategories(primaryRegion).catch(() => [] as any[]);

        // Pre-warm official lyrics for top Popular Right Now & Fresh Finds songs in PostgreSQL
        try {
          const { fetchLyrics } = await import("./lyrics.service.js");
          const topLyricsSongs: Song[] = [
            ...(feed?.popular || []).slice(0, 14),
            ...(feed?.new_releases || []).slice(0, 8),
          ];
          for (let i = 0; i < topLyricsSongs.length; i += 4) {
            await Promise.all(
              topLyricsSongs
                .slice(i, i + 4)
                .map((s) =>
                  fetchLyrics(s.title, s.artist, s.duration || 0, false, s.album || "").catch(
                    () => null
                  )
                )
            );
            await new Promise((r) => setTimeout(r, 250));
          }
        } catch {}

        const dynamicArtists = topList
          .slice(0, 20)
          .map((a: any) => a?.name)
          .filter(Boolean);
        for (let i = 0; i < dynamicArtists.length; i += 3) {
          await Promise.all(
            dynamicArtists
              .slice(i, i + 3)
              .map((art) => getArtistDetails(art, primaryRegion).catch(() => null))
          );
          await new Promise((r) => setTimeout(r, 350));
        }

        const dynamicCategories = localizedCats
          .slice(0, 10)
          .map((c: any) => c?.name)
          .filter(Boolean);
        for (let i = 0; i < dynamicCategories.length; i += 3) {
          await Promise.all(
            dynamicCategories
              .slice(i, i + 3)
              .map((cat) => searchCatalog(cat, 60, primaryRegion).catch(() => null))
          );
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch {}
    })();
  }, 800);
}
