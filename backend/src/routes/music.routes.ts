import { Router } from "express";
import https from "https";
import {
  getHomeFeed,
  searchItunes,
  searchCatalog,
  getTopArtists,
  searchArtistsCatalog,
  getArtistDetails,
} from "../services/music.service.js";
import {
  resolveYoutubeVideos,
  resolveDirectAudioStream,
  prewarmMultipleAudioStreams,
} from "../services/youtube.service.js";
import { fetchLyrics } from "../services/lyrics.service.js";
import { db } from "../db/index.js";
import { genres, categories, featuredSlides } from "../db/schema.js";
import { eq, asc } from "drizzle-orm";
import axios from "axios";

const router = Router();
const streamHttpsAgent = new https.Agent({ keepAlive: true, maxSockets: 32 });

// 1. Home Feed (supports /music/feed, /content/feed, and /feed)
router.get(["/music/feed", "/content/feed", "/feed"], async (req, res) => {
  try {
    const refresh = req.query.refresh === "true";
    const feed = await getHomeFeed(refresh);
    return res.json(feed);
  } catch (error: any) {
    return res.status(500).json({ detail: error.message });
  }
});

// 2. Music Search
router.get("/music/search", async (req, res) => {
  try {
    const q = ((req.query.q as string) || (req.query.query as string) || "").trim();
    const limit = parseInt(req.query.limit as string, 10) || 50;
    if (!q) return res.json({ songs: [], artists: [], albums: [] });

    const results = await searchCatalog(q, limit);
    return res.json(results);
  } catch (error: any) {
    return res.status(500).json({ detail: error.message });
  }
});

// 3. Genre Tracks
router.get("/music/genre/:genre", async (req, res) => {
  try {
    const { genre } = req.params;
    const tracks = await searchItunes(genre, 30);
    return res.json(tracks);
  } catch (error: any) {
    return res.status(500).json({ detail: error.message });
  }
});

// 4. Genres List (supports /music/genres, /genres, /content/genres)
const getGenresHandler = async (_req: any, res: any) => {
  try {
    const list = await db.query.genres.findMany({
      where: eq(genres.active, true),
      orderBy: [asc(genres.order)],
    });
    return res.json(list);
  } catch (error: any) {
    return res.status(500).json({ detail: error.message });
  }
};
router.get("/music/genres", getGenresHandler);
router.get("/genres", getGenresHandler);
router.get("/content/genres", getGenresHandler);

// 5. Categories List (supports /music/categories, /categories, /content/categories)
const getCategoriesHandler = async (_req: any, res: any) => {
  try {
    const list = await db.query.categories.findMany({
      orderBy: [asc(categories.order)],
    });
    return res.json(list);
  } catch (error: any) {
    return res.status(500).json({ detail: error.message });
  }
};
router.get("/music/categories", getCategoriesHandler);
router.get("/categories", getCategoriesHandler);
router.get("/content/categories", getCategoriesHandler);

// 6. Featured Slides (supports /music/featured, /featured, /content/featured-slides)
const getFeaturedHandler = async (_req: any, res: any) => {
  try {
    const slides = await db.query.featuredSlides.findMany({
      where: eq(featuredSlides.active, true),
      orderBy: [asc(featuredSlides.order)],
    });

    const mapped = slides.map((s) => {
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
    return res.json(mapped);
  } catch (error: any) {
    return res.status(500).json({ detail: error.message });
  }
};
router.get("/music/featured", getFeaturedHandler);
router.get("/featured", getFeaturedHandler);
router.get("/content/featured-slides", getFeaturedHandler);

// 7. Top Artists (supports optional ?q= query for live on-demand artist discovery)
router.get("/music/top-artists", async (req, res) => {
  try {
    const q = ((req.query.q as string) || (req.query.query as string) || "").trim();
    if (q) {
      const searchedArtists = await searchArtistsCatalog(q, 24);
      return res.json(searchedArtists);
    }
    const forceRefresh = req.query.refresh === "true";
    const artists = await getTopArtists(forceRefresh);
    return res.json(artists);
  } catch (error: any) {
    return res.status(500).json({ detail: error.message });
  }
});

// 8. Artist Profile Details
router.get("/music/artist/:name", async (req, res) => {
  try {
    const { name } = req.params;
    const details = await getArtistDetails(decodeURIComponent(name));
    return res.json(details);
  } catch (error: any) {
    return res.status(500).json({ detail: error.message });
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
    return res.status(500).json({ detail: error.message, ids: [], videoId: null });
  }
});

// 10a. Pre-warm direct audio stream URLs for upcoming/previous queue tracks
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
  return res.json({ ok: true, queued: uniqueIds.length });
};
router.post("/music/prewarm", prewarmStreamsHandler);
router.get("/music/prewarm", prewarmStreamsHandler);

// 10b. Direct High-Bitrate Studio Master Audio Stream Proxy (supports HTTP 206 Range scrubbing & Web Audio API DSP)
router.get("/music/stream/:videoId", async (req, res) => {
  try {
    const videoId = String(req.params.videoId || "").trim();
    if (videoId !== "cloudmaster" && !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      return res.status(400).json({ detail: "Invalid videoId" });
    }

    const forceRefresh = req.query.refresh === "true";
    const metaHint = {
      title: typeof req.query.title === "string" ? req.query.title : undefined,
      artist: typeof req.query.artist === "string" ? req.query.artist : undefined,
      album: typeof req.query.album === "string" ? req.query.album : undefined,
      duration: req.query.duration ? Number(req.query.duration) || 0 : undefined,
    };

    let resolved = await resolveDirectAudioStream(videoId, forceRefresh, metaHint);
    if (!resolved) {
      return res.status(404).json({ detail: "Direct master stream unavailable" });
    }

    const rangeHeader = req.headers.range;

    // Case A: Assembled fMP4 AAC Buffer (SoundCloud 160kbps CloudFront CDN) -> serve exact HTTP 206 byte ranges from RAM
    if (resolved.kind === "buffer" && resolved.buffer) {
      const buf = resolved.buffer;
      const total = buf.length;
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      res.setHeader("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges");
      res.setHeader("Content-Type", resolved.contentType || "audio/mp4");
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

    // Case B: Direct Upstream Stream URL (YouTube ITAG 140 or NetEase 320kbps MP3)
    const fetchStream = async (url: string) =>
      axios.get(url, {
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

    let upstream;
    try {
      upstream = await fetchStream(resolved.url!);
    } catch {
      // If cached upstream URL expired or returned 403, refresh once and retry
      resolved = await resolveDirectAudioStream(videoId, true, metaHint);
      if (!resolved) {
        return res.status(404).json({ detail: "Direct master stream unavailable" });
      }
      if (resolved.kind === "buffer" && resolved.buffer) {
        res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
        res.setHeader("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges");
        res.setHeader("Content-Type", resolved.contentType || "audio/mp4");
        res.setHeader("Accept-Ranges", "bytes");
        res.setHeader("Content-Length", String(resolved.buffer.length));
        return res.status(200).end(resolved.buffer);
      }
      upstream = await fetchStream(resolved.url!);
    }

    res.status(upstream.status);
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges");
    res.setHeader(
      "Content-Type",
      String(upstream.headers["content-type"] || resolved.contentType || "audio/mp4")
    );
    res.setHeader("Accept-Ranges", String(upstream.headers["accept-ranges"] || "bytes"));
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (upstream.headers["content-length"]) {
      res.setHeader("Content-Length", String(upstream.headers["content-length"]));
    }
    if (upstream.headers["content-range"]) {
      res.setHeader("Content-Range", String(upstream.headers["content-range"]));
    }

    req.on("close", () => {
      try {
        upstream.data?.destroy?.();
      } catch {}
    });

    upstream.data.on("error", () => {
      if (!res.headersSent) {
        res.status(502).end();
      } else {
        res.end();
      }
    });

    upstream.data.pipe(res);
  } catch (error: any) {
    if (!res.headersSent) {
      return res.status(502).json({ detail: error.message || "Audio stream proxy failed" });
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
    return res.status(500).json({ detail: error.message });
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

// 13. Geo Location via Client IP (fast-paths local/private IPs & caches public IP lookups)
const geoIpCache = new Map<
  string,
  { data: { country: string; country_code: string; city: string }; expiresAt: number }
>();
const DEFAULT_GEO = { country: "Philippines", country_code: "PH", city: "Manila" };

router.get("/geo/location", async (req, res) => {
  try {
    const edgeCountry = String(
      req.headers["cf-ipcountry"] || req.headers["x-vercel-ip-country"] || ""
    )
      .trim()
      .toUpperCase();
    if (/^[A-Z]{2}$/.test(edgeCountry) && edgeCountry !== "XX" && edgeCountry !== "T1") {
      if (edgeCountry === "PH") return res.json(DEFAULT_GEO);
      let countryName = edgeCountry;
      try {
        countryName =
          new Intl.DisplayNames(["en"], { type: "region" }).of(edgeCountry) || edgeCountry;
      } catch {}
      return res.json({ country: countryName, country_code: edgeCountry, city: "" });
    }

    const rawForwarded = req.headers["x-forwarded-for"];
    const rawIp =
      typeof rawForwarded === "string"
        ? rawForwarded.split(",")[0].trim()
        : req.socket.remoteAddress || "";
    const safeIp = /^[0-9a-fA-F.:]{3,45}$/.test(rawIp) ? rawIp : "";

    const isPrivateOrLoopback =
      !safeIp ||
      safeIp === "::1" ||
      safeIp === "127.0.0.1" ||
      safeIp.startsWith("::ffff:127.") ||
      safeIp.startsWith("10.") ||
      safeIp.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(safeIp);

    if (isPrivateOrLoopback) {
      return res.json(DEFAULT_GEO);
    }

    const now = Date.now();
    const cached = geoIpCache.get(safeIp);
    if (cached && cached.expiresAt > now) {
      return res.json(cached.data);
    }

    const geo = await axios
      .get(
        `http://ip-api.com/json/${encodeURIComponent(safeIp)}?fields=country,countryCode,city`,
        { timeout: 2500 }
      )
      .catch(() => null);
    if (geo?.data?.country) {
      const payload = {
        country: geo.data.country,
        country_code: geo.data.countryCode || "",
        city: geo.data.city || "",
      };
      geoIpCache.set(safeIp, { data: payload, expiresAt: now + 60 * 60 * 1000 });
      return res.json(payload);
    }
  } catch {}
  return res.json(DEFAULT_GEO);
});

export default router;
