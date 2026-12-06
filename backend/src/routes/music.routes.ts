import { Router } from "express";
import {
  getHomeFeed,
  searchItunes,
  searchCatalog,
  getTopArtists,
  getArtistDetails,
} from "../services/music.service.js";
import { resolveYoutubeVideos } from "../services/youtube.service.js";
import { db } from "../db/index.js";
import { genres, categories, featuredSlides } from "../db/schema.js";
import { eq, asc } from "drizzle-orm";
import axios from "axios";

const router = Router();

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

// 7. Top Artists
router.get("/music/top-artists", async (req, res) => {
  try {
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
    const duration = parseInt(req.query.duration as string, 10) || 0;
    const refresh = req.query.refresh === "true";

    if (!title || !artist) {
      return res.status(400).json({ detail: "title and artist are required" });
    }

    const ids = await resolveYoutubeVideos(title, artist, duration, refresh);
    return res.json({ ids, videoId: ids[0] || null });
  } catch (error: any) {
    return res.status(500).json({ detail: error.message, ids: [], videoId: null });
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

// 13. Geo Location via Client IP
router.get("/geo/location", async (req, res) => {
  try {
    const rawForwarded = req.headers["x-forwarded-for"];
    const rawIp =
      typeof rawForwarded === "string"
        ? rawForwarded.split(",")[0].trim()
        : req.socket.remoteAddress || "";
    const safeIp = /^[0-9a-fA-F.:]{3,45}$/.test(rawIp) ? rawIp : "";
    const geo = await axios
      .get(`http://ip-api.com/json/${encodeURIComponent(safeIp)}?fields=country,countryCode,city`, {
        timeout: 3000,
      })
      .catch(() => null);
    if (geo?.data?.country) {
      return res.json({
        country: geo.data.country,
        country_code: geo.data.countryCode,
        city: geo.data.city,
      });
    }
  } catch { }
  return res.json({ country: "Philippines", country_code: "PH", city: "Manila" });
});

export default router;
