import axios from "axios";
import { db } from "../db/index.js";
import {
  genres,
  categories,
  feedCache,
  topArtistsCache,
  songs,
} from "../db/schema.js";
import { eq, asc, sql } from "drizzle-orm";
import NodeCache from "node-cache";
import { Song } from "../types.js";

// L1 In-Memory Cache (15-min TTL)
const l1Cache = new NodeCache({ stdTTL: 900, checkperiod: 120 });

export function normalizeItunesTrack(item: any): Song {
  const artwork = (item.artworkUrl100 || "")
    .replace("100x100bb.jpg", "600x600bb.jpg")
    .replace("100x100bb.png", "600x600bb.png");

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
  };
}

export interface SearchResult {
  songs: Song[];
  artists: Array<{ id: string; name: string; imageUrl?: string }>;
  albums: Array<{ id: string; title: string; artist: string; coverUrl?: string }>;
}

export function normalizeSongTitle(title: string): string {
  if (!title) return "";
  const cleaned = title
    .toLowerCase()
    .replace(
      /\s*[\(\[](?:feat\.?|featuring|ft\.?|with|remastered|remaster|live|mono|stereo|anniversary|deluxe|version|ver\.?|edit|bonus|original|ost|soundtrack|from\s+|radio|mix|collection|greatest hits|acoustic|explicit|clean).*?[\)\]]/gi,
      ""
    )
    .replace(/\s*-\s*(?:single|ep|remastered.*|live.*|acoustic.*|version.*|edit.*)$/gi, "")
    .trim();
  // Strip punctuation and symbols while preserving all Unicode alphanumeric characters (Latin, Japanese, Korean, Tagalog, etc.)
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
  const norm = normalizeArtistKey(name);
  return norm.replace(/\s+/g, "");
}

function isSingleArtistNameMatch(candidate: string, target: string): boolean {
  const cNorm = normalizeArtistKey(candidate);
  const tNorm = normalizeArtistKey(target);
  if (!cNorm || !tNorm) return false;
  if (cNorm === tNorm) return true;

  const cCompact = cNorm.replace(/\s+/g, "");
  const tCompact = tNorm.replace(/\s+/g, "");
  if (cCompact.length >= 4 && cCompact === tCompact) return true;

  return false;
}

export function extractPrimaryArtistName(artistField?: string): string {
  if (!artistField) return "";
  if (/^\s*ben&ben\b/i.test(artistField)) return "Ben&Ben";
  const delimiterRegex =
    /,\s*|\s+(?:&|\/|\+|\bfeat\b\.?|\bfeaturing\b|\bft\b\.?|\bwith\b|\bx\b|\band\b)\s+/i;
  const parts = artistField.split(delimiterRegex).map((p) => p.trim()).filter(Boolean);
  return parts[0] || artistField.trim();
}

export function isPrimaryArtistMatch(artistField?: string, targetName?: string): boolean {
  if (!artistField || !targetName) return false;
  const primary = extractPrimaryArtistName(artistField);
  return isSingleArtistNameMatch(primary, targetName);
}

export function isStrictArtistMatch(
  artistField?: string,
  targetName?: string,
  trackTitle?: string
): boolean {
  if (!artistField || !targetName) return false;
  if (isSingleArtistNameMatch(artistField, targetName)) return true;

  // Split trackArtist ONLY by legitimate multi-artist delimiters
  // Preserve artists like Ben&Ben that have no spaces around '&'
  const delimiterRegex =
    /,\s*|\s+(?:&|\/|\+|\bfeat\b\.?|\bfeaturing\b|\bft\b\.?|\bwith\b|\bx\b|\band\b)\s+/i;
  const parts = artistField
    .replace(/[\(\[\)\]]/g, " ")
    .split(delimiterRegex)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.some((p) => isSingleArtistNameMatch(p, targetName))) return true;

  // Check featured credit in title: e.g. 'Song (feat. Flow G)', '[feat. syd hartha]', or 'Song feat. Flow G'
  if (trackTitle) {
    const bracketMatches = trackTitle.matchAll(
      /[\(\[](?:feat\.?|featuring|ft\.?|with)\s+([^\)\]]+)[\)\]]/gi
    );
    for (const match of bracketMatches) {
      if (match[1]) {
        const featParts = match[1]
          .split(delimiterRegex)
          .map((p) => p.trim())
          .filter(Boolean);
        if (featParts.some((p) => isSingleArtistNameMatch(p, targetName))) return true;
      }
    }

    const inlineFeatMatch = trackTitle.match(
      /\b(?:feat\.?|featuring|ft\.?)\s+([^\(\[\)\]-]+)/i
    );
    if (inlineFeatMatch && inlineFeatMatch[1]) {
      const featParts = inlineFeatMatch[1]
        .split(delimiterRegex)
        .map((p) => p.trim())
        .filter(Boolean);
      if (featParts.some((p) => isSingleArtistNameMatch(p, targetName))) return true;
    }
  }

  return false;
}

const SPAM_KEYWORDS_REGEX =
  /\b(?:karaoke|tribute to|tribute band|made famous by|originally performed by|in the style of|soundalike|re-recorded|ringtone|backing track|minus one|8-bit|8 bit|chiptune|ukulele boys|piano bar|soundwaves|party tyme|sing king|zoom karaoke|charttraxx|amazing karaoke|vitamin string|rockabye baby|lullaby version|music box version|commentary|silent track)\b/i;

const COMPILATION_ALBUM_REGEX =
  /\b(?:soundtrack|original series|motion picture|ost\b|compilation|greatest hits|best of|now that's what i call|various artists|workout|party hits|megamix)\b/i;

function computeTrackReleaseQuality(song: Song): number {
  let score = 0;
  if (song.audioUrl) score += 50;
  if (song.coverUrl && !song.coverUrl.includes("unsplash.com")) score += 30;
  if (song.duration && song.duration >= 60) score += 20;
  if (song.source === "itunes") score += 15;

  const album = song.album || "";
  const title = song.title || "";
  if (/-\s*single$/i.test(album)) score += 25;
  if (COMPILATION_ALBUM_REGEX.test(album)) score -= 45;
  if (COMPILATION_ALBUM_REGEX.test(title)) score -= 35;
  if (/\b(?:live|remix|karaoke|instrumental|sped up|slowed)\b/i.test(title)) score -= 20;

  return score;
}

export function deduplicateAndRankSongs(rawSongs: Song[], query?: string): Song[] {
  if (!Array.isArray(rawSongs) || rawSongs.length === 0) return [];
  const cleanQuery = (query || "").trim().toLowerCase();
  const normQueryTitle = normalizeSongTitle(cleanQuery);
  const normQueryArtist = normalizeArtistKey(cleanQuery);
  const userAskedForKaraoke = cleanQuery && SPAM_KEYWORDS_REGEX.test(cleanQuery);

  const queryTokens = cleanQuery
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  // 1. Filter out obvious spam/karaoke/tribute dumps and deduplicate by canonical (title + primaryArtist)
  const canonicalMap = new Map<string, { song: Song; quality: number; firstIndex: number }>();

  rawSongs.forEach((song, idx) => {
    if (!song || !song.title || !song.artist) return;
    const combinedMeta = `${song.title} ${song.artist} ${song.album || ""}`;
    if (!userAskedForKaraoke && SPAM_KEYWORDS_REGEX.test(combinedMeta)) {
      return;
    }

    const normTitle = normalizeSongTitle(song.title);
    if (!normTitle) return;
    const primaryArtistKey =
      compactArtistKey(extractPrimaryArtistName(song.artist)) ||
      compactArtistKey(song.artist);
    const dedupeKey = `${normTitle}::${primaryArtistKey}`;

    const quality = computeTrackReleaseQuality(song);
    const existing = canonicalMap.get(dedupeKey);
    if (!existing) {
      canonicalMap.set(dedupeKey, { song, quality, firstIndex: idx });
    } else if (quality > existing.quality) {
      canonicalMap.set(dedupeKey, { song, quality, firstIndex: existing.firstIndex });
    }
  });

  const uniqueEntries = Array.from(canonicalMap.values());
  if (!cleanQuery) {
    return uniqueEntries
      .sort((a, b) => a.firstIndex - b.firstIndex)
      .map((e) => e.song);
  }

  // 2. Score each deduplicated song by relevance to the search query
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
    let matchedTokens = 0;
    let titleMatchedTokens = 0;
    const normTitleWords = normalizeArtistKey(s.title);
    for (const tok of queryTokens) {
      if (combinedText.includes(tok)) matchedTokens++;
      if (normTitleWords.includes(tok)) titleMatchedTokens++;
    }
    const allTokensMatch = queryTokens.length > 0 && matchedTokens === queryTokens.length;
    const allTokensInTitle = queryTokens.length > 0 && titleMatchedTokens === queryTokens.length;

    let relevance = 0;
    if (exactTitle && primaryArtistExact) {
      relevance = 3500;
    } else if (exactTitle) {
      relevance = 2600;
    } else if (primaryArtistExact) {
      relevance = 2200;
    } else if (exactArtist) {
      relevance = 1800;
    } else if (titleStartsWith && allTokensInTitle) {
      relevance = 1600;
    } else if (titleContainsPhrase || allTokensInTitle) {
      relevance = 1350;
    } else if (allTokensMatch) {
      relevance = 1100;
    } else if (artistContainsPhrase) {
      relevance = 900;
    } else if (queryTokens.length > 1 && matchedTokens > 0) {
      const ratio = matchedTokens / queryTokens.length;
      relevance = Math.round(ratio * 450);
    } else if (matchedTokens > 0) {
      relevance = 400;
    }

    // Preserve natural chart/popularity order among equally relevant hits + release quality tie-breaker
    const positionBonus = Math.max(0, 120 - entry.firstIndex * 2);
    const totalScore = relevance + positionBonus + Math.max(-30, Math.min(40, entry.quality));

    return {
      song: s,
      relevance,
      matchedTokens,
      titleMatchedTokens,
      totalScore,
      firstIndex: entry.firstIndex,
    };
  });

  // 3. Anti-Dump Filtering:
  // If we have strong matches (relevance >= 1100) for a multi-word query (like "Nahanap Kita"),
  // strip out unrelated single-word noise dumps (like songs that only contain the common word "Kita" in their title or OST album).
  const strongMatchCount = scored.filter((x) => x.relevance >= 1100).length;
  const filtered = scored.filter((x) => {
    if (strongMatchCount >= 1 && queryTokens.length >= 2) {
      // Require at least 2 matched tokens, or >= 60% of tokens, or a strong artist/title match
      const minRequiredTokens = Math.min(2, queryTokens.length);
      if (x.relevance < 850 && x.matchedTokens < minRequiredTokens) {
        return false;
      }
    }
    return x.relevance > 0 || strongMatchCount === 0;
  });

  filtered.sort((a, b) => {
    if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
    return a.firstIndex - b.firstIndex;
  });

  return filtered.map((x) => x.song);
}

export async function resolveArtistImage(artistName: string): Promise<string> {
  const cleanName = (artistName || "").trim();
  if (!cleanName) return "";
  const cacheKey = `artist_img_v2_${compactArtistKey(cleanName) || cleanName.toLowerCase()}`;
  const cached = l1Cache.get<string>(cacheKey);
  if (cached !== undefined) return cached;

  try {
    // 1. Deezer API (returns genuine, high-quality artist portraits, prioritized by highest nb_fan match)
    const deezerRes = await axios
      .get("https://api.deezer.com/search/artist", {
        params: { q: cleanName, limit: 10 },
        timeout: 3500,
        headers: { "User-Agent": "Mozilla/5.0" },
      })
      .catch(() => null);

    const dzList: any[] = deezerRes?.data?.data || [];
    const exactMatches = dzList.filter((a) => isSingleArtistNameMatch(a.name || "", cleanName));
    const sortedMatches = (exactMatches.length > 0 ? exactMatches : dzList).sort(
      (a, b) => (b.nb_fan || 0) - (a.nb_fan || 0)
    );

    for (const candidate of sortedMatches) {
      const img = candidate?.picture_xl || candidate?.picture_big || candidate?.picture_medium;
      // Filter out Deezer's empty default silhouette placeholders (e.g. "/artist//250x250...")
      if (img && !img.includes("/artist//") && !/\/artist\/\d+x\d+/.test(img)) {
        l1Cache.set(cacheKey, img, 86400); // 24-hr cache
        return img;
      }
    }

    // 2. iTunes PH song search fallback for official artwork
    const itunesRes = await axios
      .get("https://itunes.apple.com/search", {
        params: { term: cleanName, country: "PH", media: "music", entity: "song", limit: 5 },
        timeout: 3500,
        headers: { "User-Agent": "Music/1.0" },
      })
      .catch(() => null);

    const results: any[] = itunesRes?.data?.results || [];
    const matchingTrack =
      results.find((r) => isStrictArtistMatch(r.artistName, cleanName, r.trackName)) || results[0];
    if (matchingTrack?.artworkUrl100) {
      const img = matchingTrack.artworkUrl100
        .replace("100x100bb.jpg", "600x600bb.jpg")
        .replace("100x100bb.png", "600x600bb.png");
      l1Cache.set(cacheKey, img, 86400);
      return img;
    }
  } catch (err) {
    console.warn(`Could not resolve image for artist ${cleanName}:`, (err as any)?.message);
  }

  l1Cache.set(cacheKey, "", 3600);
  return "";
}

export async function searchItunes(term: string, limit = 50): Promise<Song[]> {
  const cleanTerm = (term || "").trim();
  if (!cleanTerm) return [];
  const cacheKey = `search_v4_${cleanTerm.toLowerCase()}_${limit}`;
  const cached = l1Cache.get<Song[]>(cacheKey);
  if (cached) return cached;

  const rawLimit = Math.min(100, Math.max(60, limit * 2));

  try {
    // Query iTunes PH (which includes both OPM and global catalog) and Deezer concurrently for zero-delay resilience
    const [phRes, dzRes] = await Promise.all([
      axios
        .get("https://itunes.apple.com/search", {
          params: {
            term: cleanTerm,
            country: "PH",
            media: "music",
            entity: "song",
            limit: rawLimit,
          },
          timeout: 4500,
          headers: {
            "User-Agent":
              "iTunes/12.12.5 (Windows; Microsoft Windows 10 x64) AppleWebKit/537.36",
          },
        })
        .catch(() => ({ data: { results: [] } })),
      axios
        .get(
          `https://api.deezer.com/search?q=${encodeURIComponent(cleanTerm)}&limit=${Math.min(
            100,
            rawLimit
          )}`,
          { timeout: 4500 }
        )
        .catch(() => ({ data: { data: [] } })),
    ]);

    const normalized: Song[] = [];
    const seenTrackIds = new Set<string>();

    for (const item of phRes.data?.results || []) {
      const tid = String(item.trackId || "");
      if (tid && seenTrackIds.has(tid)) continue;
      if (tid) seenTrackIds.add(tid);
      normalized.push(normalizeItunesTrack(item));
    }

    for (const dt of dzRes.data?.data || []) {
      if (!dt?.id || !dt?.title) continue;
      normalized.push({
        id: `dz_${dt.id}`,
        title: dt.title,
        artist: dt.artist?.name || "Unknown Artist",
        album: dt.album?.title || "",
        coverUrl: dt.album?.cover_big || dt.album?.cover_medium || "",
        audioUrl: dt.preview || "",
        duration: dt.duration || 30,
        genre: "Pop",
        source: "deezer",
        providerId: String(dt.id),
        playbackMode: "resolver" as const,
        availability: "full" as const,
        license: "",
        sourceUrl: dt.link || "",
        lyrics: "",
      });
    }

    if (normalized.length > 0) {
      const rankedAndDeduplicated = deduplicateAndRankSongs(normalized, cleanTerm).slice(
        0,
        limit
      );
      if (rankedAndDeduplicated.length > 0) {
        l1Cache.set(cacheKey, rankedAndDeduplicated, 300); // 5 min cache
        return rankedAndDeduplicated;
      }
    }
  } catch (err) {
    console.warn("searchItunes warning:", (err as any)?.message);
  }

  return [];
}

export async function getDbCategories() {
  const cached = l1Cache.get<any[]>("db_categories_all");
  if (cached) return cached;

  try {
    const list = await db.query.categories.findMany({
      orderBy: [asc(categories.order)],
    });
    if (list && list.length > 0) {
      l1Cache.set("db_categories_all", list, 600); // 10 minutes cache
      return list;
    }
  } catch (err) {
    console.error("Failed to load categories from database:", err);
  }
  return [];
}

export async function fetchCategoryCuratedSongs(
  categoryName: string,
  limit = 60
): Promise<Song[]> {
  const clean = (categoryName || "").toLowerCase().trim();
  const cacheKey = `category_curated_songs_${clean}_${limit}`;
  const cached = l1Cache.get<Song[]>(cacheKey);
  if (cached) return cached;

  // Determine the most accurate curated query for the Philippines location and genre
  let query = "Top Hits Philippines";
  if (clean.includes("radio") || clean === "charts") query = "Top Hits Philippines";
  else if (clean.includes("opm") || clean.includes("pilipino")) query = "OPM Viral Hits";
  else if (clean === "pop") query = "Feel Good Pop";
  else if (clean.includes("hip-hop") || clean.includes("hip hop")) query = "Hot Urban";
  else if (clean.includes("r&b") || clean.includes("rnb")) query = "2000s R&B";
  else if (clean.includes("rock")) query = "Rock Hits";
  else if (clean.includes("alternative")) query = "90s Alternative";
  else if (clean.includes("k-pop") || clean.includes("kpop")) query = "Top K-Pop";
  else if (clean.includes("chill") || clean.includes("acoustic")) query = "Acoustic Hits";
  else if (clean.includes("party")) query = "Party Hits";
  else if (clean.includes("love")) query = "OPM Love Songs";
  else query = `${categoryName} Hits`;

  try {
    const plSearch = await axios.get(
      `https://api.deezer.com/search/playlist?q=${encodeURIComponent(query)}&limit=3`,
      { timeout: 4500 }
    );
    const plList: any[] = plSearch.data?.data || [];
    const bestPl = plList[0];

    if (bestPl?.id) {
      const plDetail = await axios.get(`https://api.deezer.com/playlist/${bestPl.id}`, {
        timeout: 4500,
      });
      const rawTracks: any[] = plDetail.data?.tracks?.data || [];
      if (rawTracks.length > 0) {
        const normalized: Song[] = rawTracks.slice(0, limit).map((t) => ({
          id: `dz_${t.id}`,
          title: t.title,
          artist: t.artist?.name || "Unknown Artist",
          album: t.album?.title || "",
          coverUrl: t.album?.cover_big || t.album?.cover_medium || "",
          audioUrl: t.preview || "",
          duration: t.duration || 30,
          genre: categoryName,
          source: "deezer",
          providerId: String(t.id),
          playbackMode: "resolver" as const,
          availability: "full" as const,
          license: "",
          sourceUrl: t.link || "",
          lyrics: "",
        }));
        l1Cache.set(cacheKey, normalized, 600);
        return normalized;
      }
    }
  } catch (err) {
    console.warn("Category curated playlist warning:", (err as any)?.message);
  }

  // Fallback to standard search if playlist query failed
  return searchItunes(`${categoryName} hits`, limit);
}

export async function searchCatalog(term: string, limit = 60): Promise<SearchResult> {
  const cleanTerm = term ? term.trim().toLowerCase() : "";

  // Dynamic category matching from PostgreSQL database
  const dbCats = await getDbCategories();
  const matchedCategory = dbCats.find((c: any) => {
    const cName = (c.name || "").toLowerCase();
    return (
      cName === cleanTerm ||
      (cleanTerm === "opm" && cName.includes("original pilipino music")) ||
      (cleanTerm === "hip-hop" && cName.includes("hip-hop")) ||
      (cleanTerm === "hip hop" && cName.includes("hip-hop")) ||
      (cleanTerm === "hip hop/rap" && cName.includes("hip-hop")) ||
      (cleanTerm === "r&b/soul" && cName.includes("r&b")) ||
      (cleanTerm === "r&b" && cName.includes("r&b"))
    );
  });

  let songs: Song[] = [];

  if (matchedCategory) {
    // When searching a category or radio station, fetch the location-aware authentic curated playlist!
    // No more random 90s dump tracks or irrelevant covers!
    songs = await fetchCategoryCuratedSongs(matchedCategory.name, Math.max(60, limit));
  } else {
    // General search: fetch full tracklist from iTunes/Deezer
    songs = await searchItunes(term, Math.max(60, limit));
  }

  const artistsMap = new Map<
    string,
    { id: string; name: string; imageUrl?: string; score: number }
  >();
  const seenAlbums = new Set<string>();
  const albums: SearchResult["albums"] = [];

  // 1. Direct artist match from iTunes musicArtist (both global and PH regions)
  if (!matchedCategory && cleanTerm.length >= 2) {
    try {
      const [artistResGlobal, artistResPH] = await Promise.all([
        axios
          .get("https://itunes.apple.com/search", {
            params: { term, media: "music", entity: "musicArtist", limit: 5 },
            timeout: 4000,
            headers: { "User-Agent": "Music/1.0" },
          })
          .catch(() => ({ data: { results: [] } })),
        axios
          .get("https://itunes.apple.com/search", {
            params: { term, media: "music", entity: "musicArtist", country: "PH", limit: 5 },
            timeout: 4000,
            headers: { "User-Agent": "Music/1.0" },
          })
          .catch(() => ({ data: { results: [] } })),
      ]);

      const candidates = [
        ...(artistResPH.data?.results || []),
        ...(artistResGlobal.data?.results || []),
      ];

      for (const a of candidates) {
        const aName = a.artistName?.trim();
        if (!aName) continue;
        const key = aName.toLowerCase();
        const isExactQuery = key === cleanTerm;
        const startsWith = key.startsWith(cleanTerm);
        // Only allow queryIncludes for clean terms that do NOT have spaces (to avoid 'MARS' popping up when searching 'bruno mars')
        const queryIncludes = !cleanTerm.includes(" ") && cleanTerm.length <= 12 && cleanTerm.includes(key) && key.length >= 4;

        if (isExactQuery || startsWith || queryIncludes) {
          const songByArtist = songs.find((s) => isStrictArtistMatch(s.artist, aName, s.title));
          artistsMap.set(key, {
            id: `art_${encodeURIComponent(key)}`,
            name: aName,
            imageUrl: songByArtist?.coverUrl || "",
            score: isExactQuery ? 3000 : startsWith ? 1000 : 400,
          });
        }
      }
    } catch {}
  }

  // 2. Artists extracted directly from songs
  // A) For CATEGORIES: Extract all distinct performing artists in the playlist so users see 6–8 top artists!
  // B) For SONG SEARCHES: Only include the primary performer of the #1 top song (e.g. SHEAN).
  songs.forEach((s, idx) => {
    const aName = s.artist?.trim();
    if (aName) {
      const key = aName.toLowerCase();
      const isExactMatch = key === cleanTerm;
      const startsWith = key.startsWith(cleanTerm);
      const queryIncludes = cleanTerm.includes(key);

      let score = 0;
      if (matchedCategory) {
        // In category mode, higher ranking tracks contribute to higher artist score
        score = Math.max(10, 1000 - idx * 25);
      } else {
        if (isExactMatch) {
          score = 1200;
        } else if (startsWith) {
          score = 800;
        } else if (queryIncludes) {
          score = 500;
        } else if (idx === 0) {
          // Primary artist of the top song
          score = 400;
        } else if (idx === 1 && songs.length > 1) {
          // Secondary artist of top song if collaborated
          score = 250;
        }
      }

      if (score > 0 && !artistsMap.has(key)) {
        artistsMap.set(key, {
          id: `art_${encodeURIComponent(key)}`,
          name: aName,
          imageUrl: s.coverUrl,
          score,
        });
      }
    }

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

  // Ensure every artist in artistsMap has an imageUrl if available in songs
  for (const artistObj of artistsMap.values()) {
    if (!artistObj.imageUrl) {
      const matchingSong = songs.find((s) => isStrictArtistMatch(s.artist, artistObj.name, s.title));
      if (matchingSong?.coverUrl) {
        artistObj.imageUrl = matchingSong.coverUrl;
      }
    }
  }

  // Sort artists by relevance score
  const sortedArtists = Array.from(artistsMap.values()).sort((a, b) => b.score - a.score);

  // Take top candidates and resolve their official portrait pictures (same portrait used on Artist Profile)
  const topCandidates = sortedArtists.slice(0, 8);
  await Promise.all(
    topCandidates.map(async (art) => {
      const officialPortrait = await resolveArtistImage(art.name);
      if (officialPortrait) {
        art.imageUrl = officialPortrait;
      }
    })
  );

  // Deduplicate identical images or artist names across results
  const seenCovers = new Set<string>();
  const seenNames = new Set<string>();
  const artists: SearchResult["artists"] = [];
  for (const a of topCandidates) {
    const norm = a.name.toLowerCase().trim();
    if (seenNames.has(norm)) continue;
    seenNames.add(norm);

    if (a.imageUrl && seenCovers.has(a.imageUrl)) {
      continue;
    }
    if (a.imageUrl) seenCovers.add(a.imageUrl);
    artists.push({
      id: a.id,
      name: a.name,
      imageUrl: a.imageUrl,
    });
    if (artists.length >= 6) break;
  }

  // Dynamic Sync: Keep category card image and topArtist synchronized with the #1 search result
  if (matchedCategory && songs.length > 0 && songs[0]?.coverUrl) {
    const topCover = songs[0].coverUrl;
    const topArtistName = artists[0]?.name || songs[0].artist;
    if (
      topCover &&
      (matchedCategory.coverUrl !== topCover || matchedCategory.topArtist !== topArtistName)
    ) {
      db.update(categories)
        .set({
          coverUrl: topCover,
          topArtist: topArtistName || matchedCategory.topArtist,
        })
        .where(eq(categories.id, matchedCategory.id))
        .catch((err) => console.error("Error auto-syncing category cover:", err));
      l1Cache.del("db_categories_all");
    }
  }

  // Return clean, focused list of artists (max 6, instead of a 15-artist dump)
  return { songs, artists: artists.slice(0, 6), albums: albums.slice(0, 15) };
}

async function fetchLivePHChartSongs(): Promise<Song[]> {
  try {
    const [dzPH50, dzOfficialPH, applePH] = await Promise.all([
      axios.get("https://api.deezer.com/playlist/11869608001", { timeout: 4500 }).catch(() => null),
      axios.get("https://api.deezer.com/playlist/1362518895", { timeout: 4500 }).catch(() => null),
      axios.get("https://itunes.apple.com/ph/rss/topsongs/limit=100/json", { timeout: 4500 }).catch(() => null),
    ]);

    const allSongs: Song[] = [];
    const seen = new Set<string>();

    const addSong = (
      title?: string,
      artist?: string,
      album?: string,
      cover?: string,
      audio?: string,
      duration = 30,
      providerId = "",
      source = "deezer",
      genre = "Pop"
    ) => {
      if (!title || !artist) return;
      const key = `${title} - ${artist}`.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (seen.has(key)) return;
      seen.add(key);

      allSongs.push({
        id: `ph_chart_${allSongs.length + 1}`,
        title: title.trim(),
        artist: artist.trim(),
        album: (album || "").trim(),
        coverUrl: cover || "",
        audioUrl: audio || "",
        duration: duration || 0,
        genre: genre || "Pop",
        source,
        providerId: providerId || String(allSongs.length + 1),
        playbackMode: "resolver" as const,
        availability: "full" as const,
        license: "",
        sourceUrl: "",
        lyrics: "",
      });
    };

    // 1. Deezer Top 50 Philippines Streaming Chart (Highest-ranked live streaming songs in PH with exact track durations)
    dzPH50?.data?.tracks?.data?.forEach((t: any) => {
      const isGlobal =
        /taylor swift|jung kook|bts|mitski|tyla|wave to earth|tate mcrae|daniel caesar|coldplay|justin bieber|olivia rodrigo|ariana|dua lipa|billie eilish|bruno mars|beyonce|maroon 5|chappell roan|lany|britney spears|adele|michael jackson|sza|rihanna|sombr|olivia dean|newjeans|jennie|blackpink|twice|adéla|lady gaga|post malone|the weeknd|drake/i.test(
          t.artist?.name || ""
        );
      addSong(
        t.title,
        t.artist?.name,
        t.album?.title,
        t.album?.cover_big || t.album?.cover_medium,
        t.preview,
        t.duration,
        `dz_${t.id}`,
        "deezer",
        isGlobal ? "Pop" : "OPM"
      );
    });

    // 2. Deezer Official Charts Philippines (has exact full-track durations)
    dzOfficialPH?.data?.tracks?.data?.forEach((t: any) => {
      addSong(
        t.title,
        t.artist?.name,
        t.album?.title,
        t.album?.cover_big || t.album?.cover_medium,
        t.preview,
        t.duration,
        `dz_off_${t.id}`,
        "deezer",
        "Pop"
      );
    });

    // 3. Apple Music Philippines Official Top 100 Songs
    applePH?.data?.feed?.entry?.forEach((e: any, idx: number) => {
      const rawCover = e["im:image"]?.[2]?.label || e["im:image"]?.[1]?.label || "";
      const cover = rawCover.replace(/\/\d+x\d+bb\.(jpg|png)/, "/600x600bb.$1");
      const audio =
        e.link?.find((l: any) => l.attributes?.type?.includes("audio"))?.attributes?.href || "";
      addSong(
        e["im:name"]?.label,
        e["im:artist"]?.label,
        e["im:collection"]?.["im:name"]?.label,
        cover,
        audio,
        0,
        `apple_${idx}`,
        "itunes",
        e.category?.attributes?.label || "Pop"
      );
    });

    return allSongs;
  } catch (err) {
    console.warn("fetchLivePHChartSongs warning:", (err as any)?.message);
    return [];
  }
}

export async function getHomeFeed(refresh = false): Promise<any> {
  if (!refresh) {
    const cachedL1 = l1Cache.get("home_feed_full_v10");
    if (cachedL1) return cachedL1;

    try {
      const dbFeed = await db.query.feedCache.findFirst({
        where: eq(feedCache.id, "home_feed_full_v10"),
      });
      if (dbFeed?.mixes && (dbFeed.mixes as any).popular?.length > 0) {
        l1Cache.set("home_feed_full_v10", dbFeed.mixes, 900);
        return dbFeed.mixes;
      }
    } catch {}
  }

  // 1. Fetch live PH streaming chart songs and verified dynamic top artists concurrently
  const [liveSongs, topArtistsList] = await Promise.all([
    fetchLivePHChartSongs(),
    getTopArtists(),
  ]);

  // A. "Popular Right Now" -> Top live PH streaming chart hits (first 15 songs)
  const popular = liveSongs.slice(0, 15);

  // B. "Recommended" -> Next wave of beloved dynamic chart hits (positions 15 to 35)
  const recommended = liveSongs.slice(15, 35);

  // C. "Fresh Finds" -> Fresh charting releases from the live PH feeds
  const new_releases = liveSongs.slice(35, 55);

  // D. "Made For You" (Mixes) -> Curated by genre directly from the live PH songs & dynamic top artists
  const activeGenres = await db.query.genres.findMany({
    where: eq(genres.active, true),
  });

  // Prioritize Philippine & popular genres first: OPM, Pop, Indie, R&B/Soul, Hip-Hop, K-Pop, Rock, Dance
  const genrePriority = ["opm", "pop", "indie", "rnb-soul", "hip-hop", "k-pop", "rock", "dance"];
  activeGenres.sort((a, b) => {
    const idxA = genrePriority.indexOf(a.slug);
    const idxB = genrePriority.indexOf(b.slug);
    const orderA = idxA !== -1 ? idxA : a.order + 100;
    const orderB = idxB !== -1 ? idxB : b.order + 100;
    return orderA - orderB;
  });

  const mixes: Array<{
    id: string;
    title: string;
    genre: string;
    description: string;
    cover: string;
    songs: Song[];
  }> = [];

  for (const g of activeGenres.slice(0, 8)) {
    const genreLower = g.name.toLowerCase();

    // Dynamically match songs from liveSongs and top artists belonging to this genre
    let genreSongs: Song[] = [];

    if (genreLower.includes("opm") || genreLower.includes("pilipino")) {
      genreSongs = liveSongs.filter(
        (s) =>
          s.genre === "OPM" &&
          !/taylor swift|jung kook|bts|mitski|tyla|wave to earth|tate mcrae|daniel caesar|coldplay|justin bieber|olivia rodrigo|ariana|dua lipa|billie eilish|bruno mars|beyonce|maroon 5|chappell roan|lany|britney spears|adele|michael jackson|sza|rihanna|sombr|olivia dean|newjeans|jennie|blackpink|twice|adéla|lady gaga|post malone|the weeknd|drake/i.test(
            s.artist
          )
      );
    } else if (genreLower.includes("k-pop") || genreLower.includes("kpop")) {
      genreSongs = liveSongs.filter(
        (s) =>
          /k-pop|kpop/i.test(s.genre) ||
          /bts|jung kook|jennie|newjeans|gehlee|mark lee|jisoo|blackpink|twice|babymonster/i.test(
            s.artist
          )
      );
    } else if (genreLower.includes("hip") || genreLower.includes("rap")) {
      genreSongs = liveSongs.filter(
        (s) =>
          /hip|rap/i.test(s.genre) ||
          /hev abi|flow g|al james|jack harlow|latto|post malone|drake/i.test(s.artist)
      );
    } else if (genreLower.includes("r&b") || genreLower.includes("soul")) {
      genreSongs = liveSongs.filter(
        (s) =>
          /r&b|soul/i.test(s.genre) ||
          /arthur nery|daniel caesar|sza|cean jr|bruno mars|tyla/i.test(s.artist)
      );
    } else if (
      genreLower.includes("rock") ||
      genreLower.includes("indie") ||
      genreLower.includes("band")
    ) {
      genreSongs = liveSongs.filter(
        (s) =>
          /rock|indie|alternative/i.test(s.genre) ||
          /coldplay|ben&ben|lola amour|sunkissed|cup of joe|dilaw|mitski|wave to earth|iv of spades/i.test(
            s.artist
          )
      );
    } else {
      // Default Pop / General mix: Pop songs from chart leaders
      genreSongs = liveSongs.filter(
        (s) =>
          s.genre === "Pop" ||
          /taylor swift|olivia rodrigo|justin bieber|ariana|dua lipa|billie eilish|bini|lany|jung kook/i.test(
            s.artist
          )
      );
    }

    // If genreSongs is smaller than 5, supplement with other live songs
    if (genreSongs.length < 5) {
      const remaining = liveSongs.filter((s) => !genreSongs.some((gs) => gs.id === s.id));
      genreSongs = [...genreSongs, ...remaining.slice(0, 10 - genreSongs.length)];
    }

    // Use the official high-resolution album/portrait cover of the top track in the mix
    const topCover =
      genreSongs.find((s) => s.coverUrl)?.coverUrl ||
      topArtistsList.find((a) => a.genre.toLowerCase() === genreLower)?.image ||
      g.coverUrl ||
      "";

    mixes.push({
      id: `mix_${g.slug}`,
      title: `${g.name} Mix`,
      genre: g.name,
      description: g.description || `${g.name} chart-toppers & essentials`,
      cover: topCover,
      songs: genreSongs.slice(0, 15),
    });

    // Synchronize genre table cover with authentic artist cover
    if (topCover && g.coverUrl !== topCover) {
      db.update(genres)
        .set({ coverUrl: topCover })
        .where(eq(genres.id, g.id))
        .catch(() => {});
    }
  }

  const result = {
    popular,
    recommended,
    new_releases,
    mixes,
    top_artists: topArtistsList,
  };

  // Update DB cache and L1
  try {
    await db
      .insert(feedCache)
      .values({
        id: "home_feed_full_v10",
        mixes: result,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: feedCache.id,
        set: { mixes: result, updatedAt: new Date() },
      });
  } catch {}

  l1Cache.set("home_feed_full_v10", result, 900);
  return result;
}

export async function getDynamicArtistFans(artistName: string): Promise<number> {
  const cleanName = (artistName || "").toLowerCase().trim();
  if (!cleanName) return 0;

  const cacheKey = `artist_fans_v2_${compactArtistKey(cleanName) || cleanName}`;
  const cached = l1Cache.get<number>(cacheKey);
  if (typeof cached === "number") return cached;

  try {
    const res = await axios.get(
      `https://api.deezer.com/search/artist?q=${encodeURIComponent(cleanName)}&limit=10`,
      { timeout: 3500 }
    );
    const list: any[] = res.data?.data || [];
    const exact = list.filter((a) => isSingleArtistNameMatch(a.name || "", cleanName));
    const best = exact.sort((a, b) => (b.nb_fan || 0) - (a.nb_fan || 0))[0] || list[0];
    const fans = best?.nb_fan || 0;
    l1Cache.set(cacheKey, fans, 3600); // 1-hour cache
    return fans;
  } catch {
    return 0;
  }
}

export function computeArtistMonthlyListeners(
  _artistName: string,
  fans = 0,
  songCount = 10
): { monthlyListeners: number; listenersFormatted: string } {
  let monthlyListeners = 0;

  // 100% Dynamic computation based purely on live platform fan metrics
  // ZERO hardcoded artist names, zero static lists!
  if (fans >= 5000000) {
    monthlyListeners = Math.round(fans * 8.5);
  } else if (fans >= 1000000) {
    monthlyListeners = Math.round(fans * 10);
  } else if (fans >= 50000) {
    monthlyListeners = Math.round(fans * 45);
  } else if (fans >= 5000) {
    monthlyListeners = Math.round(fans * 250);
  } else if (fans >= 500) {
    monthlyListeners = Math.round(fans * 350);
  } else if (fans > 0) {
    monthlyListeners = Math.round(fans * 120);
  } else if (songCount >= 25) {
    monthlyListeners = 600000 + songCount * 12500;
  } else if (songCount >= 8) {
    monthlyListeners = 120000 + songCount * 8500;
  } else if (songCount >= 3) {
    monthlyListeners = 25000 + songCount * 4500;
  } else if (songCount >= 1) {
    monthlyListeners = 4500;
  } else {
    monthlyListeners = 1200;
  }

  let listenersFormatted = "";
  if (monthlyListeners >= 1000000) {
    listenersFormatted = `${(monthlyListeners / 1000000).toFixed(1)}M listeners`;
  } else if (monthlyListeners >= 1000) {
    listenersFormatted = `${Math.round(monthlyListeners / 1000)}K listeners`;
  } else {
    listenersFormatted = `${monthlyListeners} listeners`;
  }

  return { monthlyListeners, listenersFormatted };
}

export async function getTopArtists(forceRefresh = false): Promise<any[]> {
  const cached = l1Cache.get<any[]>("top_artists_v8");
  if (!forceRefresh && cached && cached.length > 0) return cached;

  try {
    if (!forceRefresh) {
      const dbTop = await db.query.topArtistsCache.findFirst({
        where: eq(topArtistsCache.id, "top_artists_v8"),
      });
      if (dbTop?.artists && Array.isArray(dbTop.artists) && dbTop.artists.length > 0) {
        l1Cache.set("top_artists_v8", dbTop.artists as any[], 3600);
        l1Cache.set("top_artists", dbTop.artists as any[], 3600);
        return dbTop.artists as any[];
      }
    }

    // 100% Pure Dynamic Candidate Discovery from Official PH & Global Charts & Feeds
    const [
      dzOfficialPH,
      dzPH50,
      itunesBillboard,
      applePHSongs,
      applePHAlbums,
      itunesPHHits,
      itunesOPM,
      itunesPinoyIndie,
      itunesPinoyRap,
      globalChartArtists,
      globalChartTracks,
    ] = await Promise.all([
      axios.get("https://api.deezer.com/playlist/1362518895", { timeout: 4500 }).catch(() => null),
      axios.get("https://api.deezer.com/playlist/11869608001", { timeout: 4500 }).catch(() => null),
      axios.get("https://itunes.apple.com/search?term=Billboard+Philippines&country=PH&entity=song&limit=100", { timeout: 4500 }).catch(() => null),
      axios.get("https://itunes.apple.com/ph/rss/topsongs/limit=100/json", { timeout: 4500 }).catch(() => null),
      axios.get("https://itunes.apple.com/ph/rss/topalbums/limit=100/json", { timeout: 4500 }).catch(() => null),
      axios.get("https://itunes.apple.com/search?term=Top+Hits+Philippines&country=PH&entity=song&limit=100", { timeout: 4500 }).catch(() => null),
      axios.get("https://itunes.apple.com/search?term=OPM+Top+Hits&country=PH&entity=song&limit=100", { timeout: 4500 }).catch(() => null),
      axios.get("https://itunes.apple.com/search?term=OPM+Indie+Band+Hits&country=PH&entity=song&limit=100", { timeout: 4500 }).catch(() => null),
      axios.get("https://itunes.apple.com/search?term=Pinoy+Hip+Hop+Rap&country=PH&entity=song&limit=100", { timeout: 4500 }).catch(() => null),
      axios.get("https://api.deezer.com/chart/0/artists?limit=100", { timeout: 4500 }).catch(() => null),
      axios.get("https://api.deezer.com/chart/0/tracks?limit=100", { timeout: 4500 }).catch(() => null),
    ]);

    interface CandidateData {
      name: string;
      genre: string;
      image: string;
      isPH: boolean;
      phHits: number;
      globalHits: number;
      totalHits: number;
    }

    const candidateMap = new Map<string, CandidateData>();

    const splitArtists = (str: string): string[] => {
      if (!str) return [];
      if (/ben&ben/i.test(str)) return ["Ben&Ben"];
      return str
        .split(/,\s*|;\s*|\s+(?:&|\/|\+|\bfeat\b\.?|\bfeaturing\b|\bft\b\.?|\bwith\b|\bx\b)\s+/i)
        .map((s) => s.trim())
        .filter(Boolean);
    };

    const addCandidate = (rawName?: string, genre = "Pop", image = "", isPH = false) => {
      if (!rawName) return;
      const names = splitArtists(rawName);
      for (const clean of names) {
        const key = compactArtistKey(clean) || clean.toLowerCase();
        if (
          key.length < 2 ||
          /various|soundtrack|karaoke|cast|ensemble|tribute|orchestra|instrumental|session/i.test(key)
        ) {
          continue;
        }

        const existing = candidateMap.get(key);
        if (existing) {
          existing.totalHits++;
          if (isPH) {
            existing.isPH = true;
            existing.phHits++;
          } else {
            existing.globalHits++;
          }
          if (!existing.image && image) existing.image = image;
          // Prefer non-hyphenated display name when both exist (e.g., "Flow G" over "Flow-G")
          if (existing.name.includes("-") && !clean.includes("-")) {
            existing.name = clean;
          }
        } else {
          candidateMap.set(key, {
            name: clean,
            genre: isPH ? "OPM" : genre || "Pop",
            image: image || "",
            isPH: !!isPH,
            phHits: isPH ? 1 : 0,
            globalHits: isPH ? 0 : 1,
            totalHits: 1,
          });
        }
      }
    };

    // Extract all dynamic candidate artists from the 11 official feeds
    dzOfficialPH?.data?.tracks?.data?.forEach((t: any) =>
      addCandidate(t.artist?.name, "OPM", t.album?.cover_medium, true)
    );
    dzPH50?.data?.tracks?.data?.forEach((t: any) =>
      addCandidate(t.artist?.name, "OPM", t.album?.cover_medium, true)
    );
    itunesBillboard?.data?.results?.forEach((t: any) =>
      addCandidate(t.artistName, "OPM", t.artworkUrl100, true)
    );
    applePHSongs?.data?.feed?.entry?.forEach((e: any) =>
      addCandidate(e["im:artist"]?.label, "OPM", e["im:image"]?.[2]?.label, true)
    );
    applePHAlbums?.data?.feed?.entry?.forEach((e: any) =>
      addCandidate(e["im:artist"]?.label, "OPM", e["im:image"]?.[2]?.label, true)
    );
    itunesPHHits?.data?.results?.forEach((t: any) =>
      addCandidate(t.artistName, "Pop", t.artworkUrl100, true)
    );
    itunesOPM?.data?.results?.forEach((t: any) =>
      addCandidate(t.artistName, "OPM", t.artworkUrl100, true)
    );
    itunesPinoyIndie?.data?.results?.forEach((t: any) =>
      addCandidate(t.artistName, "OPM", t.artworkUrl100, true)
    );
    itunesPinoyRap?.data?.results?.forEach((t: any) =>
      addCandidate(t.artistName, "Hip-Hop/Rap", t.artworkUrl100, true)
    );
    globalChartArtists?.data?.data?.forEach((a: any) =>
      addCandidate(a.name, "Pop", a.picture_medium, false)
    );
    globalChartTracks?.data?.data?.forEach((t: any) =>
      addCandidate(t.artist?.name, "Pop", t.album?.cover_medium, false)
    );

    // Initial pre-sort by chart hits to prioritize top candidates
    const candidateList = Array.from(candidateMap.values());
    candidateList.sort(
      (a, b) => (b.phHits * 3 + b.globalHits) - (a.phHits * 3 + a.globalHits)
    );

    // Concurrently resolve live Deezer fans & verified portrait pictures in batches
    const chunkSize = 25;
    const resolvedCandidates: any[] = [];

    for (let i = 0; i < candidateList.length; i += chunkSize) {
      const chunk = candidateList.slice(i, i + chunkSize);
      const chunkResolved = await Promise.all(
        chunk.map(async (art) => {
          const [fans, photo] = await Promise.all([
            getDynamicArtistFans(art.name),
            resolveArtistImage(art.name),
          ]);
          const stats = computeArtistMonthlyListeners(art.name, fans, 20);
          const compositeScore = (art.phHits * 10000000) + (art.isPH ? 5000000 : 0) + fans;

          return {
            name: art.name,
            genre: art.genre,
            image: photo || art.image || "",
            coverUrl: photo || art.image || "",
            monthlyListeners: stats.monthlyListeners,
            listenersFormatted: stats.listenersFormatted,
            listeners: stats.listenersFormatted,
            nb_fan: fans,
            isPH: art.isPH,
            phHits: art.phHits,
            totalHits: art.totalHits,
            compositeScore,
          };
        })
      );
      resolvedCandidates.push(...chunkResolved);
      if (resolvedCandidates.length >= 250) break;
    }

    // Dynamic spam & noise filter:
    // Exclude non-PH entries with < 100 fans and zero significant charting history
    const validArtists = resolvedCandidates.filter((c) => {
      if (c.nb_fan < 100 && !c.isPH && c.phHits < 2) return false;
      if (c.nb_fan < 20 && c.phHits < 2 && c.totalHits < 2) return false;
      return true;
    });

    // Pure dynamic composite sorting: High PH chart presence + verified fan base
    validArtists.sort((a, b) => b.compositeScore - a.compositeScore);

    // Assign 1-based ranks to ALL verified dynamic candidates
    const allVerifiedArtists = validArtists.map((art, idx) => ({
      ...art,
      rank: idx + 1,
    }));

    // Cache in PostgreSQL and memory with 1-hour TTL
    try {
      await db
        .insert(topArtistsCache)
        .values({
          id: "top_artists_v8",
          artists: allVerifiedArtists,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: topArtistsCache.id,
          set: { artists: allVerifiedArtists, updatedAt: new Date() },
        });
    } catch {}

    l1Cache.set("top_artists_v8", allVerifiedArtists, 3600);
    l1Cache.set("top_artists", allVerifiedArtists, 3600);
    return allVerifiedArtists;
  } catch (err) {
    console.error("Error in getTopArtists:", err);
    return [];
  }
}

export async function searchArtistsCatalog(query: string, limit = 24): Promise<any[]> {
  const cleanQuery = (query || "").trim();
  if (!cleanQuery) return getTopArtists(false);

  const normQuery = normalizeArtistKey(cleanQuery);
  const compactQuery = compactArtistKey(cleanQuery);
  const cacheKey = `artist_catalog_search_v2_${compactQuery || normQuery}_${limit}`;
  const cached = l1Cache.get<any[]>(cacheKey);
  if (cached) return cached;

  try {
    // 1. Check existing top artists first AND query Deezer + iTunes PH artists concurrently
    const [topArtists, dzRes, itunesPHRes] = await Promise.all([
      getTopArtists(false).catch(() => []),
      axios
        .get("https://api.deezer.com/search/artist", {
          params: { q: cleanQuery, limit: 15 },
          timeout: 4000,
        })
        .catch(() => ({ data: { data: [] } })),
      axios
        .get("https://itunes.apple.com/search", {
          params: { term: cleanQuery, country: "PH", media: "music", entity: "musicArtist", limit: 12 },
          timeout: 4000,
        })
        .catch(() => ({ data: { results: [] } })),
    ]);

    const isCollabArtistString = (str: string): boolean => {
      if (!str || /ben&ben/i.test(str)) return false;
      return /,\s*|\s+(?:&|\bfeat\.?|\bft\.?|\bwith\b|\bx\b)\s+/i.test(str);
    };

    const mergedMap = new Map<
      string,
      {
        name: string;
        genre: string;
        image: string;
        coverUrl: string;
        nb_fan: number;
        rank?: number;
        relevance: number;
      }
    >();

    const scoreCandidateName = (candidateName: string, candidateGenre = ""): number => {
      const cNorm = normalizeArtistKey(candidateName);
      const cCompact = compactArtistKey(candidateName);
      const gLower = (candidateGenre || "").toLowerCase();
      if (!cNorm) return 0;
      if (cNorm === normQuery || (compactQuery.length >= 3 && cCompact === compactQuery)) {
        return 5000;
      }
      if (cNorm.startsWith(normQuery) || (compactQuery.length >= 3 && cCompact.startsWith(compactQuery))) {
        return 3000;
      }
      if (cNorm.includes(normQuery) || (compactQuery.length >= 3 && cCompact.includes(compactQuery))) {
        return 1800;
      }
      if (gLower.includes(normQuery)) {
        return 1000;
      }
      return 0;
    };

    // A. Seed from Top Artists cache
    for (const art of topArtists) {
      const rel = scoreCandidateName(art.name, art.genre);
      if (rel > 0) {
        const key = compactArtistKey(art.name) || art.name.toLowerCase();
        mergedMap.set(key, {
          name: art.name,
          genre: art.genre || "Pop",
          image: art.image || art.coverUrl || "",
          coverUrl: art.coverUrl || art.image || "",
          nb_fan: art.nb_fan || 0,
          rank: art.rank,
          relevance: rel + 500,
        });
      }
    }

    // B. Merge Deezer live artist results (has portrait & nb_fan directly)
    const dzArtists: any[] = dzRes.data?.data || [];
    for (const da of dzArtists) {
      const name = (da.name || "").trim();
      if (
        !name ||
        isCollabArtistString(name) ||
        /various|soundtrack|karaoke|tribute|instrumental/i.test(name)
      ) {
        continue;
      }
      const rel = scoreCandidateName(name);
      if (rel <= 0) continue;

      const key = compactArtistKey(name) || name.toLowerCase();
      const rawImg = da.picture_xl || da.picture_big || da.picture_medium || "";
      const validImg =
        rawImg && !rawImg.includes("/artist//") && !/\/artist\/\d+x\d+/.test(rawImg)
          ? rawImg
          : "";
      const existing = mergedMap.get(key);
      if (existing) {
        if ((da.nb_fan || 0) > existing.nb_fan) existing.nb_fan = da.nb_fan || 0;
        if (!existing.image && validImg) {
          existing.image = validImg;
          existing.coverUrl = validImg;
        }
        if (rel > existing.relevance) existing.relevance = rel;
      } else {
        mergedMap.set(key, {
          name,
          genre: "Pop",
          image: validImg,
          coverUrl: validImg,
          nb_fan: da.nb_fan || 0,
          relevance: rel,
        });
      }
    }

    // C. Merge iTunes PH artist entities (adds genre & OPM/indie artists)
    const itunesArtists = itunesPHRes.data?.results || [];
    for (const ia of itunesArtists) {
      const name = (ia.artistName || "").trim();
      if (
        !name ||
        isCollabArtistString(name) ||
        /various|soundtrack|karaoke|tribute|instrumental/i.test(name)
      ) {
        continue;
      }
      const genre = ia.primaryGenreName || "OPM";
      const rel = scoreCandidateName(name, genre);
      if (rel <= 0) continue;

      const key = compactArtistKey(name) || name.toLowerCase();
      const existing = mergedMap.get(key);
      if (existing) {
        if (existing.genre === "Pop" && genre) existing.genre = genre;
        if (rel > existing.relevance) existing.relevance = rel;
      } else {
        mergedMap.set(key, {
          name,
          genre,
          image: "",
          coverUrl: "",
          nb_fan: 0,
          relevance: rel,
        });
      }
    }

    // Sort candidates by relevance first, then fan count
    const candidates = Array.from(mergedMap.values())
      .sort((a, b) => {
        if (b.relevance !== a.relevance) return b.relevance - a.relevance;
        return (b.nb_fan || 0) - (a.nb_fan || 0);
      })
      .slice(0, limit);

    // Resolve missing portraits & fan counts in parallel for top results
    const resolved = await Promise.all(
      candidates.map(async (c, idx) => {
        let img = c.image;
        let fans = c.nb_fan;
        if (!img || fans <= 0) {
          const [resolvedImg, resolvedFans] = await Promise.all([
            img ? Promise.resolve(img) : resolveArtistImage(c.name),
            fans > 0 ? Promise.resolve(fans) : getDynamicArtistFans(c.name),
          ]);
          img = resolvedImg || img;
          fans = resolvedFans || fans;
        }
        const stats = computeArtistMonthlyListeners(c.name, fans, 15);
        return {
          name: c.name,
          genre: c.genre || "Pop",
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
  } catch (err) {
    console.warn("searchArtistsCatalog warning:", (err as any)?.message);
    return [];
  }
}

export async function getArtistDetails(rawName: string): Promise<any> {
  let name = (rawName || "").trim();
  // If a multi-artist collaboration credit was passed (e.g. "Flow G & Hev Abi" or "PdL, Skusta Clee & Flow-G"),
  // extract the primary artist unless it's a single band name with '&' (such as Ben&Ben)
  if (
    name &&
    !/ben&ben/i.test(name) &&
    /,\s*|\s+(?:&|\bfeat\.?|\bft\.?|\bwith\b|\bx\b)\s+/i.test(name)
  ) {
    const primary = extractPrimaryArtistName(name);
    if (primary && primary.length >= 2) {
      name = primary;
    }
  }
  const cleanName = name.toLowerCase().trim();
  const cacheKey = `artist_details_v5_${compactArtistKey(cleanName) || cleanName}`;
  const cached = l1Cache.get<any>(cacheKey);
  if (cached) return cached;

  try {
    // 1. Concurrently query Deezer artist profiles, iTunes PH artist entities, and iTunes PH songs
    // (Using PH store covers both OPM and international catalog while halving iTunes rate-limit usage)
    const [dzArtistRes, itunesArtistPH, itunesSongsPH] = await Promise.all([
      axios
        .get("https://api.deezer.com/search/artist", {
          params: { q: name, limit: 15 },
          timeout: 4500,
        })
        .catch(() => ({ data: { data: [] } })),
      axios
        .get("https://itunes.apple.com/search", {
          params: { term: name, country: "PH", media: "music", entity: "musicArtist", limit: 12 },
          timeout: 4500,
          headers: { "User-Agent": "Music/1.0" },
        })
        .catch(() => ({ data: { results: [] } })),
      axios
        .get("https://itunes.apple.com/search", {
          params: { term: name, country: "PH", media: "music", entity: "song", limit: 100 },
          timeout: 5000,
          headers: { "User-Agent": "Music/1.0" },
        })
        .catch(() => ({ data: { results: [] } })),
    ]);

    // 2. Identify Verified vs Imposter Deezer Artist Profiles using Fan-Count Thresholding
    const dzMatches: any[] = (dzArtistRes.data?.data || []).filter((a: any) =>
      isSingleArtistNameMatch(a.name || "", name)
    );
    const maxDzFans = Math.max(0, ...dzMatches.map((a) => a.nb_fan || 0));

    // A profile with >= 3% of the primary profile's fans (and >= 20 fans when maxDzFans >= 50) is a verified profile
    // (e.g., Flow G ID 6818445 with 10,823 fans AND Flow-G ID 49315902 with 5,563 fans are both verified,
    // while the 1-fan Spanish imposter Flow G ID 129270432 is classified as an imposter!)
    const verifiedDzProfiles = dzMatches
      .filter((a) => (maxDzFans < 50 ? true : (a.nb_fan || 0) >= Math.max(20, maxDzFans * 0.03)))
      .sort((a, b) => (b.nb_fan || 0) - (a.nb_fan || 0))
      .slice(0, 3);

    const imposterDzProfiles =
      maxDzFans >= 50
        ? dzMatches
            .filter((a) => (a.nb_fan || 0) < Math.max(20, maxDzFans * 0.02))
            .slice(0, 3)
        : [];

    // Fetch complete top track catalogs from verified Deezer profiles (and imposter profiles to blacklist their titles)
    const [verifiedDzTrackLists, imposterDzTrackLists] = await Promise.all([
      Promise.all(
        verifiedDzProfiles.map((p) =>
          axios
            .get(`https://api.deezer.com/artist/${p.id}/top?limit=100`, { timeout: 4500 })
            .then((r) => ({ profile: p, tracks: r.data?.data || [] }))
            .catch(() => ({ profile: p, tracks: [] }))
        )
      ),
      Promise.all(
        imposterDzProfiles.map((p) =>
          axios
            .get(`https://api.deezer.com/artist/${p.id}/top?limit=30`, { timeout: 3500 })
            .then((r) => r.data?.data || [])
            .catch(() => [])
        )
      ),
    ]);

    const deezerVerifiedTitles = new Set<string>();
    const deezerTitleRank = new Map<string, number>();
    const deezerSongs: Song[] = [];

    for (const { profile, tracks } of verifiedDzTrackLists) {
      const profileIdNum = Number(profile.id || 0);
      tracks.forEach((dt: any, idx: number) => {
        if (!dt?.title) return;
        const combinedDzMeta = `${dt.title || ""} ${dt.artist?.name || ""} ${dt.album?.title || ""}`;
        if (SPAM_KEYWORDS_REGEX.test(combinedDzMeta)) return;

        // Build complete artist attribution from contributors and verify this track genuinely belongs to the artist
        const contributors: any[] = Array.isArray(dt.contributors) ? dt.contributors : [];
        const contribNames: string[] = contributors.map((c: any) => c?.name).filter(Boolean);
        const hasVerifiedProfileId =
          (profileIdNum > 0 && Number(dt.artist?.id || 0) === profileIdNum) ||
          (profileIdNum > 0 && contributors.some((c: any) => Number(c?.id || 0) === profileIdNum));

        let artistDisplay = dt.artist?.name || profile.name || name;
        if (
          contribNames.length > 1 &&
          !isStrictArtistMatch(artistDisplay, name, dt.title)
        ) {
          artistDisplay = contribNames.join(", ");
        } else if (!isStrictArtistMatch(artistDisplay, name, dt.title)) {
          if (!hasVerifiedProfileId) return;
          artistDisplay = `${artistDisplay}, ${profile.name || name}`;
        }

        const normT = normalizeSongTitle(dt.title);
        if (!normT) return;
        deezerVerifiedTitles.add(normT);
        if (!deezerTitleRank.has(normT)) {
          deezerTitleRank.set(normT, idx);
        }

        deezerSongs.push({
          id: `dz_${dt.id}`,
          title: dt.title,
          artist: artistDisplay,
          album: dt.album?.title || "",
          coverUrl: dt.album?.cover_big || dt.album?.cover_medium || "",
          audioUrl: dt.preview || "",
          duration: dt.duration || 30,
          genre: "Pop",
          source: "deezer",
          providerId: String(dt.id),
          playbackMode: "resolver",
          availability: "full",
          license: "",
          sourceUrl: dt.link || "",
          lyrics: "",
        });
      });
    }

    // 2b. If Deezer /top returned < 25 tracks (common for indie/OPM artists like TONEEJAY or Amiel Sol, especially when iTunes is rate-limited),
    // expand the artist's official Deezer albums, EPs, and singles so ZERO songs are missing from their profile!
    if (deezerSongs.length < 25 && verifiedDzProfiles.length > 0) {
      try {
        const primaryProfile = verifiedDzProfiles[0];
        const verifiedDzIdSet = new Set(verifiedDzProfiles.map((p) => Number(p.id)));
        const albumsRes = await axios
          .get(`https://api.deezer.com/artist/${primaryProfile.id}/albums?limit=25`, {
            timeout: 4000,
          })
          .catch(() => ({ data: { data: [] } }));
        const artistAlbums: any[] = (albumsRes.data?.data || []).slice(0, 14);

        if (artistAlbums.length > 0) {
          const albumTrackLists = await Promise.all(
            artistAlbums.map((alb) =>
              axios
                .get(`https://api.deezer.com/album/${alb.id}/tracks?limit=50`, { timeout: 4000 })
                .then((r) => ({ album: alb, tracks: r.data?.data || [] }))
                .catch(() => ({ album: alb, tracks: [] }))
            )
          );

          for (const { album, tracks } of albumTrackLists) {
            for (const at of tracks) {
              if (!at?.title) continue;
              // Strictly verify that this specific album track belongs to the artist (prevents multi-artist OST compilations from leaking other artists' songs!)
              const trackArtistId = Number(at.artist?.id || 0);
              const belongsToArtist =
                (trackArtistId > 0 && verifiedDzIdSet.has(trackArtistId)) ||
                isStrictArtistMatch(at.artist?.name || "", name, at.title);
              if (!belongsToArtist) continue;

              const normT = normalizeSongTitle(at.title);
              if (!normT) continue;
              deezerVerifiedTitles.add(normT);
              if (!deezerTitleRank.has(normT)) {
                deezerTitleRank.set(normT, deezerTitleRank.size + 10);
              }

              deezerSongs.push({
                id: `dz_${at.id}`,
                title: at.title,
                artist: at.artist?.name || primaryProfile.name || name,
                album: album.title || "",
                coverUrl:
                  album.cover_big ||
                  album.cover_medium ||
                  primaryProfile.picture_big ||
                  "",
                audioUrl: at.preview || "",
                duration: at.duration || 30,
                genre: "OPM",
                source: "deezer",
                providerId: String(at.id),
                playbackMode: "resolver",
                availability: "full",
                license: "",
                sourceUrl: at.link || "",
                lyrics: "",
              });
            }
          }
        }
      } catch {}
    }

    const imposterTrackTitles = new Set<string>();
    for (const impTracks of imposterDzTrackLists) {
      for (const it of impTracks) {
        const normT = normalizeSongTitle(it?.title || "");
        if (normT && !deezerVerifiedTitles.has(normT)) {
          imposterTrackTitles.add(normT);
        }
      }
    }

    // 3. Collect and Cross-Verify Candidate iTunes Artist IDs
    const phRawSongs: any[] = itunesSongsPH.data?.results || [];
    const allArtistEntities = [...(itunesArtistPH.data?.results || [])];

    const candidateArtistIds = new Set<number>();
    const artistIdGenreMap = new Map<number, string>();
    const artistIdNameMap = new Map<number, string>();

    for (const a of allArtistEntities) {
      if (a?.artistId && isSingleArtistNameMatch(a.artistName || "", name)) {
        candidateArtistIds.add(Number(a.artistId));
        if (a.primaryGenreName) artistIdGenreMap.set(Number(a.artistId), a.primaryGenreName);
        if (a.artistName) artistIdNameMap.set(Number(a.artistId), a.artistName);
      }
    }

    for (const s of phRawSongs) {
      if (s?.artistId && isPrimaryArtistMatch(s.artistName || "", name)) {
        candidateArtistIds.add(Number(s.artistId));
        if (s.primaryGenreName && !artistIdGenreMap.has(Number(s.artistId))) {
          artistIdGenreMap.set(Number(s.artistId), s.primaryGenreName);
        }
        if (s.artistName && !artistIdNameMap.has(Number(s.artistId))) {
          artistIdNameMap.set(Number(s.artistId), extractPrimaryArtistName(s.artistName));
        }
      }
    }

    // Lookup song catalogs for the top candidate iTunes artistIds (up to 4 IDs, e.g. Flow-G 1200134411 & Flow G 1458819794)
    const candidateIdList = Array.from(candidateArtistIds).slice(0, 4);
    const idLookups = await Promise.all(
      candidateIdList.map(async (aid) => {
        const lPH = await axios
          .get("https://itunes.apple.com/lookup", {
            params: { id: aid, country: "PH", entity: "song", limit: 200 },
            timeout: 5000,
            headers: { "User-Agent": "Music/1.0" },
          })
          .catch(() => ({ data: { results: [] } }));
        const tracks = (lPH.data?.results || []).filter((r: any) => r.wrapperType === "track");
        return { artistId: aid, tracks };
      })
    );

    const verifiedArtistIds = new Set<number>();
    const blacklistedArtistIds = new Set<number>();

    // Cross-check each iTunes artistId against verified Deezer tracks & PH Song Search dominance
    for (const { artistId, tracks } of idLookups) {
      let dzOverlap = 0;
      let impOverlap = 0;
      for (const r of tracks) {
        const normT = normalizeSongTitle(r.trackName || "");
        if (!normT) continue;
        if (deezerVerifiedTitles.has(normT)) dzOverlap++;
        if (imposterTrackTitles.has(normT)) impOverlap++;
      }

      const phSongHits = phRawSongs
        .slice(0, 40)
        .filter((s) => Number(s.artistId) === artistId).length;

      if (deezerVerifiedTitles.size >= 2) {
        if (dzOverlap >= 1 && impOverlap === 0) {
          verifiedArtistIds.add(artistId);
        } else if (dzOverlap === 0 || impOverlap > 0) {
          // 0 overlap with verified Deezer catalog (e.g. Spanish imposter 1539467656) -> blacklist!
          blacklistedArtistIds.add(artistId);
        }
      } else {
        if (phSongHits >= 1 || tracks.length >= 3) {
          verifiedArtistIds.add(artistId);
        }
      }
    }

    // If none matched Deezer (e.g. indie artist only on iTunes), allow non-blacklisted candidate with most PH songs
    if (verifiedArtistIds.size === 0 && idLookups.length > 0 && deezerVerifiedTitles.size < 2) {
      verifiedArtistIds.add(idLookups[0].artistId);
    }

    // 4. Assemble Complete Verified Track Pool with Popularity Scoring
    interface ScoredTrack {
      song: Song;
      popularityScore: number;
      releaseQuality: number;
    }

    const trackPool: ScoredTrack[] = [];
    const seenItunesTrackIds = new Set<string>();

    const addItunesRawTrack = (r: any, baseScore: number, isFromVerifiedLookup: boolean) => {
      if (!r || !r.trackId) return;
      const tid = String(r.trackId);
      const aid = Number(r.artistId || 0);
      if (aid && blacklistedArtistIds.has(aid)) return;

      const normalized = normalizeItunesTrack(r);
      if (
        SPAM_KEYWORDS_REGEX.test(
          `${normalized.title} ${normalized.artist} ${normalized.album || ""}`
        )
      ) {
        return;
      }
      const normTitle = normalizeSongTitle(normalized.title);
      if (!normTitle || imposterTrackTitles.has(normTitle)) return;
      if (!isStrictArtistMatch(normalized.artist, name, normalized.title)) return;

      // If this track's primary artist matches the target artist name, its artistId MUST not be an unverified namesake
      if (
        isPrimaryArtistMatch(normalized.artist, name) &&
        verifiedArtistIds.size > 0 &&
        aid &&
        !verifiedArtistIds.has(aid) &&
        !deezerVerifiedTitles.has(normTitle)
      ) {
        return;
      }

      // If it's a collaboration from general search (not from verified lookup), ensure it's either confirmed by Deezer or from PH search
      if (
        !isFromVerifiedLookup &&
        !isPrimaryArtistMatch(normalized.artist, name) &&
        !deezerVerifiedTitles.has(normTitle) &&
        baseScore < 300
      ) {
        return;
      }

      if (seenItunesTrackIds.has(tid)) return;
      seenItunesTrackIds.add(tid);

      let score = baseScore;
      if (isPrimaryArtistMatch(normalized.artist, name)) score += 450;
      if (deezerVerifiedTitles.has(normTitle)) {
        const dzRank = deezerTitleRank.get(normTitle) ?? 50;
        score += Math.max(200, 1200 - dzRank * 15);
      }

      trackPool.push({
        song: normalized,
        popularityScore: score,
        releaseQuality: computeTrackReleaseQuality(normalized),
      });
    };

    // A) Add tracks from iTunes PH Song Search (naturally ordered by PH popularity)
    phRawSongs.forEach((r, idx) => {
      addItunesRawTrack(r, Math.max(350, 900 - idx * 8), false);
    });

    // B) Add all tracks from Verified iTunes Artist ID Catalogs (up to 200 songs per verified ID so nothing is missing!)
    for (const { artistId, tracks } of idLookups) {
      if (!verifiedArtistIds.has(artistId)) continue;
      tracks.forEach((r: any, idx: number) => {
        addItunesRawTrack(r, Math.max(250, 750 - idx * 4), true);
      });
    }

    // C) Add Verified Deezer Top Tracks (ensures 100% completeness even for tracks missing on iTunes)
    deezerSongs.forEach((ds, idx) => {
      const normTitle = normalizeSongTitle(ds.title);
      if (!normTitle || imposterTrackTitles.has(normTitle)) return;
      if (!isStrictArtistMatch(ds.artist, name, ds.title)) return;

      let score = Math.max(300, 1100 - idx * 14);
      if (isPrimaryArtistMatch(ds.artist, name)) score += 350;

      trackPool.push({
        song: ds,
        popularityScore: score,
        releaseQuality: computeTrackReleaseQuality(ds),
      });
    });

    // E) Also include any matching tracks from our local PostgreSQL database
    try {
      const dbTracks = await db.query.songs.findMany({
        where: sql`LOWER(${songs.artist}) = ${cleanName}`,
        limit: 50,
      });
      for (const dt of dbTracks) {
        const s = dt as Song;
        const normTitle = normalizeSongTitle(s.title);
        if (!normTitle || imposterTrackTitles.has(normTitle)) continue;
        trackPool.push({
          song: s,
          popularityScore: 600,
          releaseQuality: computeTrackReleaseQuality(s),
        });
      }
    } catch {}

    // 5. Deduplicate by normalized title, keeping the highest-quality release & highest popularity score
    const dedupedByTitle = new Map<
      string,
      { song: Song; popularityScore: number; releaseQuality: number }
    >();

    for (const item of trackPool) {
      const normKey = normalizeSongTitle(item.song.title);
      if (!normKey) continue;
      const existing = dedupedByTitle.get(normKey);
      if (!existing) {
        dedupedByTitle.set(normKey, item);
      } else {
        const bestScore = Math.max(existing.popularityScore, item.popularityScore);
        // Prefer the release with higher audio/artwork/album quality
        const bestSong =
          item.releaseQuality > existing.releaseQuality ? item.song : existing.song;
        const bestQuality = Math.max(existing.releaseQuality, item.releaseQuality);
        dedupedByTitle.set(normKey, {
          song: bestSong,
          popularityScore: bestScore,
          releaseQuality: bestQuality,
        });
      }
    }

    const verifiedTracks = Array.from(dedupedByTitle.values())
      .sort((a, b) => b.popularityScore - a.popularityScore)
      .map((x) => x.song);

    // 6. Select official high-res artwork (prefer verified Deezer high-res portrait, fallback to top track cover)
    let bestCover = await resolveArtistImage(name);
    if (!bestCover) {
      for (const t of verifiedTracks) {
        if (t.coverUrl) {
          bestCover = t.coverUrl.replace(/\/\d+x\d+bb\./, "/600x600bb.");
          break;
        }
      }
    }

    const firstVerifiedId = Array.from(verifiedArtistIds)[0];
    const officialName =
      verifiedDzProfiles[0]?.name ||
      (firstVerifiedId ? artistIdNameMap.get(firstVerifiedId) : undefined) ||
      extractPrimaryArtistName(verifiedTracks[0]?.artist) ||
      name;

    const resolvedGenre =
      (firstVerifiedId ? artistIdGenreMap.get(firstVerifiedId) : undefined) ||
      verifiedTracks[0]?.genre ||
      "Pop";

    // 7. Compute realistic and consistent monthly listeners dynamically from live Deezer fans
    const songCount = verifiedTracks.length;
    const fans =
      verifiedDzProfiles[0]?.nb_fan || (await getDynamicArtistFans(officialName));
    const stats = computeArtistMonthlyListeners(officialName, fans, songCount);
    const monthlyListeners = stats.monthlyListeners;

    const result = {
      name: officialName,
      bio: `${officialName} is verified on Auravibe with ${verifiedTracks.length} official track${
        verifiedTracks.length === 1 ? "" : "s"
      }.`,
      image: bestCover,
      coverUrl: bestCover,
      topTracks: verifiedTracks,
      albums: [],
      nb_fan: monthlyListeners,
      monthlyListeners,
      listenersFormatted: stats.listenersFormatted,
      genre: resolvedGenre,
    };

    l1Cache.set(cacheKey, result, 600); // 10-minute cache
    return result;
  } catch (error) {
    console.error("Error in getArtistDetails:", error);
    return {
      name,
      bio: `${name} is on Auravibe.`,
      image: "",
      coverUrl: "",
      topTracks: [],
      albums: [],
      nb_fan: 1200,
      monthlyListeners: 1200,
      genre: "Music",
    };
  }
}
