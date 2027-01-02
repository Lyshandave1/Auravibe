import { Router } from "express";
import https from "https";
import { spawn } from "child_process";
import {
  getHomeFeed,
  searchCatalog,
  getTopArtists,
  searchArtistsCatalog,
  getArtistDetails,
  getLocalizedCategories,
  resolveManyArtistPortraits,
  normalizeRegion,
  RegionInfo,
  DEFAULT_REGION,
} from "../services/music.service.js";
import {
  resolveYoutubeVideos,
  resolveInstrumentalYoutubeVideo,
  resolveDirectAudioStream,
  prewarmMultipleAudioStreams,
  prewarmCloudMasterTracks,
  hasMp4DrmEncryption,
} from "../services/youtube.service.js";
import { fetchLyrics } from "../services/lyrics.service.js";
import { db } from "../db/index.js";
import { genres, categories, featuredSlides } from "../db/schema.js";
import { eq, asc } from "drizzle-orm";
import axios from "axios";
import { sanitizeErrorDetail } from "../middleware/security.js";

const router = Router();
const streamHttpsAgent = new https.Agent({ keepAlive: true, maxSockets: 32 });

// Lightweight LRU RAM cache (12 songs, 15m TTL, max 15MB/song) for proxied MP3/MP4 streams so
// forwarding/seeking on the progress bar is served in ~30ms from Railway RAM with ZERO upstream CDN stutter!
const MAX_PROXIED_CACHE_ITEMS = 24;
const MAX_PROXIED_TRACK_BYTES = 15 * 1024 * 1024;
const PROXIED_CACHE_TTL_MS = 15 * 60 * 1000;
const proxiedStreamCache = new Map<
  string,
  { buffer: Buffer; contentType: string; source: string; expiresAt: number }
>();

function getProxiedCachedBuffer(
  key: string
): { buffer: Buffer; contentType: string; source: string } | null {
  const hit = proxiedStreamCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    proxiedStreamCache.delete(key);
    return null;
  }
  // Refresh LRU order
  proxiedStreamCache.delete(key);
  proxiedStreamCache.set(key, hit);
  return { buffer: hit.buffer, contentType: hit.contentType, source: hit.source };
}

function setProxiedCachedBuffer(
  key: string,
  buffer: Buffer,
  contentType: string,
  source: string
): void {
  if (!buffer || buffer.length < 32768 || buffer.length > MAX_PROXIED_TRACK_BYTES) return;
  if (contentType.includes("mp4") && hasMp4DrmEncryption(buffer)) return;
  if (proxiedStreamCache.has(key)) proxiedStreamCache.delete(key);
  while (proxiedStreamCache.size >= MAX_PROXIED_CACHE_ITEMS) {
    const oldestKey = proxiedStreamCache.keys().next().value;
    if (oldestKey) proxiedStreamCache.delete(oldestKey);
    else break;
  }
  proxiedStreamCache.set(key, {
    buffer,
    contentType,
    source,
    expiresAt: Date.now() + PROXIED_CACHE_TTL_MS,
  });
}

function setPublicCatalogCacheHeaders(res: any, refresh: boolean) {
  res.vary("Origin");
  res.vary("Accept-Encoding");
  res.vary("X-Client-Timezone");
  if (refresh) {
    res.setHeader("Cache-Control", "no-store");
  } else {
    res.setHeader("Cache-Control", "private, max-age=60, stale-while-revalidate=300");
  }
}

function serveBufferWithRange(
  req: any,
  res: any,
  buf: Buffer,
  contentType: string,
  audioSource = "ram-cache"
) {
  const total = buf.length;
  const rangeHeader = req.headers.range;
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  res.setHeader(
    "Access-Control-Expose-Headers",
    "Content-Length, Content-Range, Accept-Ranges, X-Audio-Source"
  );
  res.setHeader("X-Audio-Source", audioSource);
  res.setHeader("Content-Type", contentType || "audio/mp4");
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (rangeHeader) {
    const parts = String(rangeHeader).replace(/bytes=/, "").split("-");
    const start = Math.max(0, parseInt(parts[0], 10) || 0);
    const end = parts[1] ? Math.min(total - 1, parseInt(parts[1], 10)) : total - 1;
    if (isNaN(start) || isNaN(end) || start > end || start >= total) {
      return res.status(416).end();
    }
    const chunk = buf.subarray(start, end + 1);
    res.status(206);
    res.setHeader("Content-Range", `bytes ${start}-${end}/${total}`);
    res.setHeader("Content-Length", String(chunk.length));
    return res.end(chunk);
  }

  res.status(200);
  res.setHeader("Content-Length", String(total));
  return res.end(buf);
}

// Dynamic Geo-IP & Timezone Region Resolver (1-hour cache + in-flight deduplication per IP)
type ResolvedRegionPayload = RegionInfo & { country: string; country_code: string };
const geoIpCache = new Map<string, { data: ResolvedRegionPayload; expiresAt: number }>();
const inFlightGeoLookups = new Map<string, Promise<ResolvedRegionPayload>>();

function inferCountryCodeFromTimezone(tzHeader?: string): string | null {
  const tz = (tzHeader || "").trim();
  if (!tz) return null;
  if (/Manila|Philippines/i.test(tz)) return "PH";
  if (/^America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Detroit|Indiana|Anchorage|Honolulu)/i.test(tz))
    return "US";
  if (/^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax)/i.test(tz)) return "CA";
  if (/^Europe\/London/i.test(tz)) return "GB";
  if (/^Asia\/Tokyo/i.test(tz)) return "JP";
  if (/^Asia\/Seoul/i.test(tz)) return "KR";
  if (/^Asia\/Singapore/i.test(tz)) return "SG";
  if (/^Australia\//i.test(tz)) return "AU";
  if (/^Europe\/Paris/i.test(tz)) return "FR";
  if (/^Europe\/Berlin/i.test(tz)) return "DE";
  if (/^America\/Sao_Paulo/i.test(tz)) return "BR";
  if (/^America\/Mexico_City/i.test(tz)) return "MX";
  return null;
}

export async function resolveRequestRegion(req: any): Promise<ResolvedRegionPayload> {
  // 1. Explicit query parameter override (?country=US or ?cc=US)
  const queryOverride = String(req.query?.country || req.query?.cc || "").trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(queryOverride)) {
    const r = normalizeRegion(queryOverride);
    return { ...r, country: r.countryName, country_code: r.countryCode };
  }

  // 2. Production CDN Edge Country Header (Cloudflare / Vercel)
  const edgeCountry = String(
    req.headers["cf-ipcountry"] || req.headers["x-vercel-ip-country"] || ""
  )
    .trim()
    .toUpperCase();
  if (/^[A-Z]{2}$/.test(edgeCountry) && edgeCountry !== "XX" && edgeCountry !== "T1") {
    const r = normalizeRegion(edgeCountry);
    return { ...r, country: r.countryName, country_code: r.countryCode };
  }

  // 3. Instant Client IANA Timezone Header (0ms — avoids blocking first-time page load on external Geo-IP APIs!)
  const tzCountry = inferCountryCodeFromTimezone(String(req.headers["x-client-timezone"] || ""));
  if (tzCountry) {
    const r = normalizeRegion(tzCountry);
    return { ...r, country: r.countryName, country_code: r.countryCode };
  }

  // 4. Client Public IP (Railway X-Forwarded-For) or Localhost Host ISP Lookup (only when timezone header absent)
  const rawForwarded = req.headers["x-forwarded-for"];
  const rawIp =
    typeof rawForwarded === "string"
      ? rawForwarded.split(",")[0].trim()
      : Array.isArray(rawForwarded) && rawForwarded[0]
        ? String(rawForwarded[0]).split(",")[0].trim()
        : req.socket?.remoteAddress || "";
  const cleanIp = rawIp.replace(/^::ffff:/i, "");
  const safeIp = /^[0-9a-fA-F.:]{3,45}$/.test(cleanIp) ? cleanIp : "";

  const isPrivateOrLoopback =
    !safeIp ||
    safeIp === "::1" ||
    safeIp === "127.0.0.1" ||
    safeIp.startsWith("10.") ||
    safeIp.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(safeIp);

  const cacheKey = isPrivateOrLoopback ? "__host__:auto" : safeIp;
  const now = Date.now();
  const cached = geoIpCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const activeLookup = inFlightGeoLookups.get(cacheKey);
  if (activeLookup) return activeLookup;

  const lookupPromise = (async (): Promise<ResolvedRegionPayload> => {
    try {
      if (!isPrivateOrLoopback) {
        const httpsGeo = await axios
          .get(`https://api.country.is/${encodeURIComponent(safeIp)}`, { timeout: 800 })
          .catch(() => null);
        const cc = String(httpsGeo?.data?.country || "").trim().toUpperCase();
        if (/^[A-Z]{2}$/.test(cc) && cc !== "XX") {
          const r = normalizeRegion(cc);
          const payload = { ...r, country: r.countryName, country_code: r.countryCode };
          geoIpCache.set(cacheKey, { data: payload, expiresAt: Date.now() + 60 * 60 * 1000 });
          return payload;
        }
      }

      const lookupUrl = isPrivateOrLoopback
        ? "http://ip-api.com/json/?fields=country,countryCode,city"
        : `http://ip-api.com/json/${encodeURIComponent(safeIp)}?fields=country,countryCode,city`;
      const geo = await axios.get(lookupUrl, { timeout: 800 }).catch(() => null);
      if (geo?.data?.countryCode) {
        const r = normalizeRegion({
          countryCode: geo.data.countryCode,
          countryName: geo.data.country,
          city: geo.data.city || "",
        });
        const payload = { ...r, country: r.countryName, country_code: r.countryCode };
        geoIpCache.set(cacheKey, { data: payload, expiresAt: Date.now() + 60 * 60 * 1000 });
        return payload;
      }
    } catch {}

    return {
      ...DEFAULT_REGION,
      country: DEFAULT_REGION.countryName,
      country_code: DEFAULT_REGION.countryCode,
    };
  })().finally(() => {
    inFlightGeoLookups.delete(cacheKey);
  });

  inFlightGeoLookups.set(cacheKey, lookupPromise);
  return lookupPromise;
}

// 1. Home Feed (supports /music/feed, /content/feed, and /feed)
router.get(["/music/feed", "/content/feed", "/feed"], async (req, res) => {
  try {
    const refresh = req.query.refresh === "true";
    const region = await resolveRequestRegion(req);
    const feed = await getHomeFeed(refresh, region);
    setPublicCatalogCacheHeaders(res, refresh);
    return res.json(feed);
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
});

// 2. Music Search
router.get("/music/search", async (req, res) => {
  try {
    const q = ((req.query.q as string) || (req.query.query as string) || "").trim();
    const limit = parseInt(req.query.limit as string, 10) || 50;
    const fast = req.query.fast === "1" || req.query.fast === "true";
    if (!q) return res.json({ songs: [], artists: [], albums: [] });

    const region = await resolveRequestRegion(req);
    const results = await searchCatalog(q, limit, region, fast);
    return res.json(results);
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
});

// 3. Genre Tracks
router.get("/music/genre/:genre", async (req, res) => {
  try {
    const { genre } = req.params;
    const limit = Math.min(80, Math.max(40, parseInt(req.query.limit as string, 10) || 60));
    const region = await resolveRequestRegion(req);
    const result = await searchCatalog(genre, limit, region);
    return res.json(result.songs || []);
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
});

// 4. Genres List (supports /music/genres, /genres, /content/genres)
const getGenresHandler = async (req: any, res: any) => {
  try {
    const region = await resolveRequestRegion(req);
    const list = await db.query.genres.findMany({
      where: eq(genres.active, true),
      orderBy: [asc(genres.order)],
    });
    const localized = list.map((g) =>
      (g.slug === "opm" || /pilipino/i.test(g.name)) && region.countryCode !== "PH"
        ? {
            ...g,
            name: `${region.countryName} Hits`,
            description: `Chartbusters and local favorites across ${region.countryName}`,
          }
        : g
    );
    setPublicCatalogCacheHeaders(res, false);
    return res.json(localized);
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
};
router.get("/music/genres", getGenresHandler);
router.get("/genres", getGenresHandler);
router.get("/content/genres", getGenresHandler);

// 5. Categories List (supports /music/categories, /categories, /content/categories)
const getCategoriesHandler = async (req: any, res: any) => {
  try {
    const refresh = req.query.refresh === "true";
    const region = await resolveRequestRegion(req);
    const list = await getLocalizedCategories(region, refresh);
    setPublicCatalogCacheHeaders(res, refresh);
    return res.json(list);
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
};
router.get("/music/categories", getCategoriesHandler);
router.get("/categories", getCategoriesHandler);
router.get("/content/categories", getCategoriesHandler);

// 6. Featured Slides (supports /music/featured, /featured, /content/featured-slides)
const getFeaturedHandler = async (req: any, res: any) => {
  try {
    const region = await resolveRequestRegion(req);
    const slides = await db.query.featuredSlides.findMany({
      where: eq(featuredSlides.active, true),
      orderBy: [asc(featuredSlides.order)],
    });

    let regionalLeadSong: any = null;
    if (region.countryCode !== "PH") {
      const regionalFeed = await getHomeFeed(false, region).catch(() => null);
      regionalLeadSong = regionalFeed?.popular?.[0] || null;
    }

    const mapped = slides.map((s) => {
      const isLocalHero = s.id === "hero_trending_opm" || /\bopm\b/i.test(s.badge || "");
      if (isLocalHero && region.countryCode !== "PH" && regionalLeadSong) {
        const title = regionalLeadSong.title;
        const subtitle = regionalLeadSong.artist;
        const badge = `TRENDING IN ${region.countryName.toUpperCase()}`;
        const description = `Stream "${title}" by ${subtitle} on Auravibe.`;
        const cover = regionalLeadSong.coverUrl || s.imageUrl || "";
        return {
          id: s.id,
          tag: badge,
          title,
          artistCallout: subtitle,
          description,
          searchTerm: subtitle,
          cover,
          imageUrl: cover,
          badge,
          subtitle,
          actionUrl: subtitle,
          order: s.order,
          active: s.active,
        };
      }

      const cleanSubtitle = (s.subtitle || "").replace(/\?\?\?/g, "—");
      return {
        id: s.id,
        tag: s.badge || "FEATURED",
        title: s.title,
        artistCallout: cleanSubtitle,
        description: s.description || cleanSubtitle,
        searchTerm: s.actionUrl || s.title,
        cover: s.imageUrl || "",
        imageUrl: s.imageUrl,
        badge: s.badge,
        subtitle: cleanSubtitle,
        actionUrl: s.actionUrl,
        order: s.order,
        active: s.active,
      };
    });
    setPublicCatalogCacheHeaders(res, false);
    return res.json(mapped);
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
};
router.get("/music/featured", getFeaturedHandler);
router.get("/featured", getFeaturedHandler);
router.get("/content/featured-slides", getFeaturedHandler);

// 7. Top Artists (supports optional ?q= query for live on-demand artist discovery)
router.get("/music/top-artists", async (req, res) => {
  try {
    const region = await resolveRequestRegion(req);
    const q = ((req.query.q as string) || (req.query.query as string) || "").trim();
    if (q) {
      const searchedArtists = await searchArtistsCatalog(q, 24, region);
      return res.json(searchedArtists);
    }
    const forceRefresh = req.query.refresh === "true";
    const artists = await getTopArtists(forceRefresh, region);
    setPublicCatalogCacheHeaders(res, forceRefresh);
    return res.json(artists);
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
});

// 8. Artist Profile Details & Batch Official Artist Portraits
router.get("/music/artists/portraits", async (req, res) => {
  try {
    const rawNames = String(req.query.names || "").trim();
    if (!rawNames) return res.json({});
    const names = rawNames
      .split(",")
      .map((s) => decodeURIComponent(s.trim()))
      .filter(Boolean);
    const region = await resolveRequestRegion(req);
    const map = await resolveManyArtistPortraits(names, region);
    return res.json(map);
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
});

router.get("/music/artist/:name", async (req, res) => {
  try {
    const { name } = req.params;
    const region = await resolveRequestRegion(req);
    const details = await getArtistDetails(decodeURIComponent(name), region);
    return res.json(details);
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
});

// 9. Providers Status
router.get("/music/providers", (_req, res) => {
  return res.json({
    itunes: { active: true, name: "Apple iTunes Preview" },
    youtube: { active: true, name: "YouTube Dual-Engine" },
    deezer: { active: true, name: "Deezer Previews" },
    uploads: { active: true, name: "User Library Storage" },
  });
});

// 10. YouTube Resolver
router.get("/music/youtube", async (req, res) => {
  try {
    const title = ((req.query.title as string) || "").trim();
    const artist = ((req.query.artist as string) || "").trim();
    const album = ((req.query.album as string) || "").trim();
    const duration = parseInt(req.query.duration as string, 10) || 0;
    const refresh = req.query.refresh === "true";

    if (!title || !artist) {
      return res.status(400).json({ detail: "title and artist are required" });
    }

    // Fire-and-forget background lyrics warm-up so PostgreSQL caches lyrics alongside YouTube resolution
    fetchLyrics(title, artist, duration, false, album).catch(() => {});

    const ids = await resolveYoutubeVideos(title, artist, duration, refresh, album);
    return res.json({ ids, videoId: ids[0] || null });
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error), ids: [], videoId: null });
  }
});

// 10a. Pre-warm direct audio stream URLs (both YouTube IDs and cloudmaster track metadata) for instant background transitions
const prewarmStreamsHandler = (req: any, res: any) => {
  const rawBodyIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
  const rawQueryIds =
    typeof req.query?.ids === "string"
      ? req.query.ids.split(",").map((s: string) => s.trim())
      : [];
  const combined = [...rawBodyIds, ...rawQueryIds]
    .map((id) => String(id || "").trim())
    .filter((id) => /^[a-zA-Z0-9_-]{11}$/.test(id));
  const uniqueIds = Array.from(new Set(combined));
  if (uniqueIds.length > 0) {
    prewarmMultipleAudioStreams(uniqueIds);
  }
  const rawTracks = Array.isArray(req.body?.tracks) ? req.body.tracks : [];
  if (rawTracks.length > 0) {
    prewarmCloudMasterTracks(rawTracks);
  }
  return res.json({ ok: true, queued: uniqueIds.length + rawTracks.length });
};
router.post("/music/prewarm", prewarmStreamsHandler);
router.get("/music/prewarm", prewarmStreamsHandler);

const karaokeInFlight = new Map<string, Promise<Buffer | null>>();
const instVidCache = new Map<string, { vid: string; expiresAt: number }>();

async function resolveInstrumentalStream(
  title: string,
  artist: string,
  duration: number,
  forceRefresh: boolean
): Promise<{
  kind: "url" | "buffer";
  url?: string;
  buffer?: Buffer;
  contentType?: string;
  source?: string;
} | null> {
  try {
    const cleanTitle = title.replace(/\s*\(feat\.[^)]*\)/gi, "").trim();
    const cacheKey = `${artist.toLowerCase().trim()}|${cleanTitle.toLowerCase()}|${Math.round(duration)}`;
    let vid = !forceRefresh ? instVidCache.get(cacheKey)?.vid : undefined;
    if (vid && (instVidCache.get(cacheKey)?.expiresAt || 0) < Date.now()) {
      vid = undefined;
    }

    if (!vid) {
      const found = await resolveInstrumentalYoutubeVideo(
        cleanTitle,
        artist,
        duration,
        forceRefresh
      );
      if (!found) return null;
      vid = found;
      if (instVidCache.size >= 200) {
        const oldest = instVidCache.keys().next().value;
        if (oldest) instVidCache.delete(oldest);
      }
      instVidCache.set(cacheKey, { vid, expiresAt: Date.now() + 60 * 60 * 1000 });
    }

    const stream = await resolveDirectAudioStream(vid, forceRefresh, {
      title: `${cleanTitle} instrumental`,
      artist,
      duration,
    });
    if (!stream) return null;
    return { ...stream, source: "karaoke-instrumental" };
  } catch {
    return null;
  }
}

function buildKaraokeBuffer(
  source: { buffer?: Buffer; url?: string },
  vocalLevel = 0
): Promise<Buffer | null> {
  return new Promise((resolve) => {
    // True mathematical M/S phase cancellation:
    // v=0.0 => c0 = 0.5*L - 0.5*R, c1 = -0.5*L + 0.5*R (-inf dB center vocal removal)
    // v=1.0 => c0 = L, c1 = R (original untouched)
    const v = Math.max(0, Math.min(100, Math.round(vocalLevel))) / 100;
    const a = ((1 + v) / 2).toFixed(3);
    const b = ((v - 1) / 2).toFixed(3);
    // Loudness-matched makeup gain so instruments stay full-volume and punchy (never quieter when mic is toggled!)
    const sideGain = (2.05 - v * 0.95).toFixed(2);
    // Preserve punchy sub-bass & kick (<130Hz) while cancelling center vocals (130Hz+)
    const filter = `asplit[low][hi];[low]lowpass=f=130,volume=1.18[b];[hi]highpass=f=130,pan=stereo|c0=${a}*c0+${b}*c1|c1=${b}*c0+${a}*c1,volume=${sideGain}[s];[b][s]amix=inputs=2:normalize=0,alimiter=limit=0.98:attack=5:release=50`;
    const args: string[] = [
      "-hide_banner",
      "-loglevel",
      "error",
      ...(source.buffer ? ["-i", "pipe:0"] : ["-reconnect", "1", "-reconnect_streamed", "1", "-i", source.url!]),
      "-af",
      filter,
      "-c:a",
      "libmp3lame",
      "-b:a",
      "192k",
      "-compression_level",
      "0",
      "-f",
      "mp3",
      "pipe:1",
    ];

    let settled = false;
    const finish = (val: Buffer | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };

    const proc = spawn("ffmpeg", args, { windowsHide: true });
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    const timer = setTimeout(() => {
      try {
        proc.kill("SIGKILL");
      } catch {}
      finish(null);
    }, 25000);

    proc.stdout.on("data", (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes <= MAX_PROXIED_TRACK_BYTES) {
        chunks.push(chunk);
      } else {
        try {
          proc.kill("SIGKILL");
        } catch {}
        finish(null);
      }
    });

    proc.on("error", () => finish(null));
    proc.on("close", (code) => {
      if (code === 0 && chunks.length > 0 && totalBytes <= MAX_PROXIED_TRACK_BYTES) {
        finish(Buffer.concat(chunks));
      } else {
        finish(null);
      }
    });

    if (source.buffer) {
      proc.stdin.on("error", () => {});
      proc.stdin.end(source.buffer);
    }
  });
}

// 10b. Direct High-Bitrate Studio Master Audio Stream Proxy (supports HTTP 206 Range scrubbing & Web Audio API DSP)
router.get("/music/stream/:videoId", async (req, res) => {
  try {
    const videoId = String(req.params.videoId || "").trim();
    if (videoId !== "cloudmaster" && !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      return res.status(400).json({ detail: "Invalid videoId" });
    }

    const forceRefresh = req.query.refresh === "true";
    const isKaraoke = req.query.karaoke === "1" || req.query.karaoke === "true";
    const isPrewarmOnly = req.query.prewarm === "1";
    const rawVocals = req.query.vocals !== undefined ? Number(req.query.vocals) : 0;
    // Quantize vocal level to 20% steps (0, 20, 40, 60, 80) for fast RAM caching
    const vocalStep = Number.isFinite(rawVocals)
      ? Math.max(0, Math.min(80, Math.round(rawVocals / 20) * 20))
      : 0;
    const metaHint = {
      title: typeof req.query.title === "string" ? req.query.title : undefined,
      artist: typeof req.query.artist === "string" ? req.query.artist : undefined,
      album: typeof req.query.album === "string" ? req.query.album : undefined,
      duration: req.query.duration ? Number(req.query.duration) || 0 : undefined,
    };

    const proxyCacheKey =
      videoId === "cloudmaster"
        ? `cm:${(metaHint.artist || "").toLowerCase().trim()}|${(metaHint.title || "").toLowerCase().trim()}|${Math.round(metaHint.duration || 0)}|${(metaHint.album || "").toLowerCase().trim()}`
        : `vid:${videoId}`;

    // Fast-path RAM hit for pure instrumental before touching any upstream resolver
    let resolved: Awaited<ReturnType<typeof resolveDirectAudioStream>> | null = null;
    if (isKaraoke && vocalStep === 0 && metaHint.title) {
      const instCacheKey = `inst_v1:${proxyCacheKey}`;
      if (!forceRefresh) {
        const instRamHit = getProxiedCachedBuffer(instCacheKey);
        if (instRamHit) {
          if (isPrewarmOnly) return res.status(204).end();
          return serveBufferWithRange(
            req,
            res,
            instRamHit.buffer,
            instRamHit.contentType,
            instRamHit.source || "karaoke-instrumental"
          );
        }
      }
      const instStream = await resolveInstrumentalStream(
        metaHint.title,
        metaHint.artist || "",
        metaHint.duration || 0,
        forceRefresh
      );
      if (instStream) {
        resolved = instStream as Awaited<ReturnType<typeof resolveDirectAudioStream>>;
        // When prewarming, pull the instrumental into RAM in background so tapping 🎤 is 100% instant (~5ms)
        if (isPrewarmOnly) {
          if (instStream.kind === "buffer" && instStream.buffer) {
            setProxiedCachedBuffer(
              instCacheKey,
              instStream.buffer,
              instStream.contentType || "audio/mp4",
              "karaoke-instrumental"
            );
          } else if (instStream.url) {
            axios
              .get<ArrayBuffer>(instStream.url, {
                responseType: "arraybuffer",
                httpsAgent: streamHttpsAgent,
                timeout: 15000,
                maxContentLength: MAX_PROXIED_TRACK_BYTES,
                headers: {
                  "User-Agent":
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                },
              })
              .then((dl) => {
                const buf = Buffer.from(dl.data);
                if (buf.length > 16 * 1024 && buf.length <= MAX_PROXIED_TRACK_BYTES) {
                  const ct =
                    String(dl.headers["content-type"] || "audio/mp4")
                      .split(";")[0]
                      .trim() || "audio/mp4";
                  setProxiedCachedBuffer(instCacheKey, buf, ct, "karaoke-instrumental");
                }
              })
              .catch(() => {});
          }
          return res.status(204).end();
        }
      }
    }

    if (!resolved) {
      resolved = await resolveDirectAudioStream(videoId, forceRefresh, metaHint);
    }
    if (!resolved) {
      return res.status(404).json({ detail: "Direct master stream unavailable" });
    }

    // Apple Music Sing / Karaoke Mode fallback (20%..80% vocals, or 0% if no instrumental found on YouTube)
    if (isKaraoke && resolved.source !== "karaoke-instrumental") {
      const karaokeKey = `karaoke_v2:${vocalStep}:${proxyCacheKey}`;
      const kHit = !forceRefresh ? getProxiedCachedBuffer(karaokeKey) : null;
      if (kHit) {
        return serveBufferWithRange(req, res, kHit.buffer, kHit.contentType, kHit.source);
      }
      let pending = karaokeInFlight.get(karaokeKey);
      if (!pending) {
        pending = (async () => {
          // Ensure base track is buffered ONCE in RAM so all vocal steps (20/40/60/80%) transcode in ~250ms instead of re-downloading!
          let baseBuf: Buffer | undefined =
            resolved.kind === "buffer" && resolved.buffer
              ? resolved.buffer
              : getProxiedCachedBuffer(proxyCacheKey)?.buffer;

          if (!baseBuf && resolved.url) {
            try {
              const dl = await axios.get<ArrayBuffer>(resolved.url, {
                responseType: "arraybuffer",
                httpsAgent: streamHttpsAgent,
                timeout: 12000,
                maxContentLength: MAX_PROXIED_TRACK_BYTES,
                headers: {
                  "User-Agent":
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                },
              });
              const b = Buffer.from(dl.data);
              if (b.length > 16 * 1024 && b.length <= MAX_PROXIED_TRACK_BYTES) {
                baseBuf = b;
                const ct =
                  String(dl.headers["content-type"] || "audio/mp4")
                    .split(";")[0]
                    .trim() || "audio/mp4";
                setProxiedCachedBuffer(proxyCacheKey, b, ct, resolved.source || "ram-cache");
              }
            } catch {}
          }

          return buildKaraokeBuffer(baseBuf ? { buffer: baseBuf } : { url: resolved.url }, vocalStep);
        })().finally(() => {
          karaokeInFlight.delete(karaokeKey);
        });
        karaokeInFlight.set(karaokeKey, pending);
      }
      const karaokeBuf = await pending;
      if (karaokeBuf) {
        setProxiedCachedBuffer(karaokeKey, karaokeBuf, "audio/mpeg", `karaoke-dsp-v${vocalStep}`);
        return serveBufferWithRange(req, res, karaokeBuf, "audio/mpeg", `karaoke-dsp-v${vocalStep}`);
      }
      // Graceful fallback to normal audio if FFmpeg is unavailable
    }

    const effectiveProxyCacheKey =
      resolved.source === "karaoke-instrumental" ? `inst_v1:${proxyCacheKey}` : proxyCacheKey;

    const rangeHeader = req.headers.range;

    // Case A: Assembled fMP4 AAC / MP3 Buffer -> serve exact HTTP 206 byte ranges from RAM
    if (resolved.kind === "buffer" && resolved.buffer) {
      return serveBufferWithRange(
        req,
        res,
        resolved.buffer,
        resolved.contentType || "audio/mp4",
        resolved.source || "buffer-clear"
      );
    }

    // Case B-Cache: If this upstream URL is already buffered in Railway RAM, serve HTTP 206 seeks in ~30ms with ZERO stutter!
    if (!forceRefresh) {
      const ramHit = getProxiedCachedBuffer(effectiveProxyCacheKey);
      if (ramHit) {
        return serveBufferWithRange(
          req,
          res,
          ramHit.buffer,
          ramHit.contentType,
          ramHit.source || "ram-cache"
        );
      }
    }

    // Case B: Direct Upstream Stream URL (JioSaavn 320kbps AAC, NetEase 320kbps MP3, or YouTube ITAG 140)
    const isValidAudioContentType = (ct: string) =>
      ct.startsWith("audio/") || ct === "application/octet-stream" || ct === "video/mp4";

    const fetchStream = async (url: string) => {
      const upstreamRes = await axios.get(url, {
        responseType: "stream",
        httpsAgent: streamHttpsAgent,
        timeout: 10000,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          ...(rangeHeader ? { Range: rangeHeader } : {}),
        },
        validateStatus: (status) => (status >= 200 && status < 300) || status === 206,
      });
      const ct = String(upstreamRes.headers["content-type"] || "")
        .split(";")[0]
        .trim()
        .toLowerCase();
      if (ct && !isValidAudioContentType(ct)) {
        try {
          upstreamRes.data?.destroy?.();
        } catch {}
        throw new Error(`Unexpected upstream content-type: ${ct}`);
      }
      return upstreamRes;
    };

    let upstream;
    try {
      upstream = await fetchStream(resolved.url!);
    } catch {
      // If cached upstream URL expired or returned 403/HTML, refresh once and retry
      resolved = await resolveDirectAudioStream(videoId, true, metaHint);
      if (!resolved) {
        return res.status(404).json({ detail: "Direct master stream unavailable" });
      }
      if (resolved.kind === "buffer" && resolved.buffer) {
        return serveBufferWithRange(
          req,
          res,
          resolved.buffer,
          resolved.contentType || "audio/mp4",
          resolved.source || "buffer-clear"
        );
      }
      upstream = await fetchStream(resolved.url!);
    }

    const activeSource = resolved.source || "direct-master";
    res.status(upstream.status);
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader(
      "Access-Control-Expose-Headers",
      "Content-Length, Content-Range, Accept-Ranges, X-Audio-Source"
    );
    res.setHeader("X-Audio-Source", activeSource);
    const rawContentType = String(
      upstream.headers["content-type"] || resolved.contentType || "audio/mp4"
    );
    const parsedCt = rawContentType.split(";")[0].trim().toLowerCase();
    const cleanContentType =
      !parsedCt || parsedCt === "application/octet-stream" || parsedCt === "video/mp4"
        ? resolved.contentType || "audio/mp4"
        : parsedCt;
    res.setHeader("Content-Type", cleanContentType);
    res.setHeader("Accept-Ranges", String(upstream.headers["accept-ranges"] || "bytes"));
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (upstream.headers["content-length"]) {
      res.setHeader("Content-Length", String(upstream.headers["content-length"]));
    }
    if (upstream.headers["content-range"]) {
      res.setHeader("Content-Range", String(upstream.headers["content-range"]));
    }

    // Tee full-file initial streams (status 200 or open-ended bytes=0- starting at byte 0) into Railway RAM
    // so subsequent Range seeks on the progress bar are served instantaneously without upstream CDN stutter!
    const isFullStartStream =
      !rangeHeader || /^bytes=0-\s*$/i.test(String(rangeHeader).trim());
    const declaredLen = parseInt(String(upstream.headers["content-length"] || "0"), 10) || 0;
    const shouldCacheToRam =
      isFullStartStream && (declaredLen === 0 || declaredLen <= MAX_PROXIED_TRACK_BYTES);
    const cacheChunks: Buffer[] = [];
    let cachedBytes = 0;
    let cacheAborted = false;

    if (shouldCacheToRam) {
      upstream.data.on("data", (chunk: Buffer) => {
        if (cacheAborted) return;
        cachedBytes += chunk.length;
        if (cachedBytes > MAX_PROXIED_TRACK_BYTES) {
          cacheAborted = true;
          cacheChunks.length = 0;
          return;
        }
        cacheChunks.push(chunk);
      });
      upstream.data.on("end", () => {
        if (!cacheAborted && cacheChunks.length > 0) {
          const fullBuf = Buffer.concat(cacheChunks, cachedBytes);
          if (declaredLen === 0 || fullBuf.length >= declaredLen * 0.98) {
            setProxiedCachedBuffer(effectiveProxyCacheKey, fullBuf, cleanContentType, activeSource);
          }
        }
      });
    }

    req.on("close", () => {
      if (!res.writableEnded) {
        cacheAborted = true;
        cacheChunks.length = 0;
      }
      try {
        upstream.data?.destroy?.();
      } catch {}
    });

    upstream.data.on("error", () => {
      cacheAborted = true;
      cacheChunks.length = 0;
      if (!res.headersSent) {
        res.status(502).end();
      } else {
        res.end();
      }
    });

    upstream.data.pipe(res);
  } catch (error: any) {
    if (!res.headersSent) {
      return res.status(502).json({ detail: sanitizeErrorDetail(error) });
    }
  }
});

// 11. Deezer Preview Proxy
router.get("/music/deezer/preview/:track_id", async (req, res) => {
  try {
    const trackId = String(req.params.track_id || "").trim();
    if (!/^[0-9]+$/.test(trackId)) {
      return res.status(400).json({ detail: "Invalid track_id" });
    }
    const deezerRes = await axios.get(`https://api.deezer.com/track/${encodeURIComponent(trackId)}`, {
      timeout: 5000,
    });
    const previewUrl = deezerRes.data?.preview;
    if (
      !previewUrl ||
      typeof previewUrl !== "string" ||
      !/^https:\/\/[a-z0-9.-]*dzcdn\.net\//i.test(previewUrl)
    ) {
      return res.status(404).json({ detail: "Preview not found" });
    }

    const audioStream = await axios.get(previewUrl, { responseType: "stream", timeout: 8000 });
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("X-Content-Type-Options", "nosniff");
    audioStream.data.pipe(res);
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
});

// 12. Audius, Jamendo, Navidrome audio stream fallbacks
router.get("/music/audius/:track_id/stream", (req, res) => {
  const trackId = String(req.params.track_id || "").trim();
  if (!/^[a-zA-Z0-9_-]+$/.test(trackId)) {
    return res.status(400).json({ detail: "Invalid track_id" });
  }
  return res.redirect(
    `https://audius-discovery-provider.audius.co/v1/tracks/${encodeURIComponent(trackId)}/stream`
  );
});

router.get("/music/jamendo/:track_id/stream", (req, res) => {
  const trackId = String(req.params.track_id || "").trim();
  if (!/^[a-zA-Z0-9_-]+$/.test(trackId)) {
    return res.status(400).json({ detail: "Invalid track_id" });
  }
  return res.redirect(
    `https://prod-1.storage.jamendo.com/?trackid=${encodeURIComponent(trackId)}&format=mp31`
  );
});

router.get("/music/navidrome/:item_id/stream", (_req, res) => {
  return res.status(501).json({ detail: "Navidrome instance not configured" });
});

router.get("/music/navidrome/:cover_id/cover", (_req, res) => {
  return res.status(501).json({ detail: "Navidrome instance not configured" });
});

// 13. Geo Location via Client IP / Edge Header (ignore X-Client-Timezone so UTC+8 Windows PCs in PH don't report Singapore)
router.get("/geo/location", async (req, res) => {
  const ipOnlyReq = {
    ...req,
    headers: { ...req.headers, "x-client-timezone": "" },
  };
  const geo = await resolveRequestRegion(ipOnlyReq);
  return res.json({
    country: geo.countryName,
    country_code: geo.countryCode,
    city: geo.city || "",
  });
});

export default router;
