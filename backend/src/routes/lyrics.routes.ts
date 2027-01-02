import { Router } from "express";
import { fetchLyrics } from "../services/lyrics.service.js";
import { authenticateToken } from "../middleware/auth.js";
import { sanitizeErrorDetail } from "../middleware/security.js";
import { db } from "../db/index.js";
import { lyricsCache } from "../db/schema.js";
import { sql } from "drizzle-orm";

const router = Router();

// 1. Fetch Synced / Plain Lyrics
router.get("/lyrics", async (req, res) => {
  try {
    const title = ((req.query.title as string) || (req.query.track_name as string) || "").trim();
    const artist = ((req.query.artist as string) || (req.query.artist_name as string) || "").trim();
    const album = ((req.query.album as string) || (req.query.album_name as string) || "").trim();
    const duration = parseInt(req.query.duration as string, 10) || 0;
    const refresh = req.query.refresh === "true";

    if (!title) {
      return res.status(400).json({ detail: "title is required" });
    }

    const lyricsData = await fetchLyrics(title, artist, duration, refresh, album);
    return res.json(lyricsData);
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
});

// 2. Lyrics Cache Stats
router.get("/lyrics/stats", async (_req, res) => {
  try {
    const [countResult] = await db.select({ count: sql<number>`count(*)` }).from(lyricsCache);
    return res.json({
      cached_lyrics_count: Number(countResult?.count || 0),
      status: "operational",
    });
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
});

// 3. Clear Lyrics Cache (Authenticated Only - OWASP A01; preserves manual v9:override:% entries)
router.post("/lyrics/cache-clear", authenticateToken, async (_req, res) => {
  try {
    await db.delete(lyricsCache).where(sql`${lyricsCache.key} NOT LIKE 'v9:override:%'`);
    return res.json({ success: true, message: "Lyrics cache cleared (manual overrides preserved)" });
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
});

// 4. i18n Languages & Translations with Public API Integration (MyMemory & LibreTranslate)
// ZERO hardcoded translations: All non-English languages are dynamically translated via Public API!

const dynamicTranslationsCache = new Map<string, Record<string, string>>();
const singlePhraseCache = new Map<string, string>();
let cachedLanguagesList: Array<{ code: string; name: string; native: string }> | null = null;
let lastLanguageFetchTime = 0;

export const ENGLISH_BASE_UI: Record<string, string> = {
  home: "Home",
  library: "Library",
  search: "Search",
  favorites: "Favorites",
  playlists: "Playlists",
  settings: "Settings",
  logout: "Log Out",
  nav_home: "Home",
  nav_search: "Search",
  nav_library: "Library",
  library_recently_played: "Recently Played",
  library_favorites: "Favorites",
  library_playlists: "Playlists",
  sign_in: "Sign In",
  sign_out: "Sign Out",
  sign_out_desc: "Sign out of your account on this device",
  settings_title: "Settings",
  settings_appearance: "Appearance",
  settings_playback: "Playback",
  settings_subscription: "Subscription",
  settings_account: "Account",
  settings_privacy: "Privacy",
  settings_application: "Application",
  theme_label: "Theme",
  theme_light: "Light",
  theme_dark: "Dark",
  theme_system: "System",
  autoplay_title: "Autoplay",
  autoplay_desc: "Automatically play the next song when the current one ends",
  crossfade_title: "Crossfade",
  crossfade_desc: "Smoothly blend between songs",
  quality_title: "Audio Quality",
  quality_desc: "Higher quality uses more data",
  profile_settings: "Profile Settings",
  profile_settings_desc: "Edit your name, bio and avatar",
  history_title: "Save Listening History",
  history_desc: "Keep a record of songs you play",
  recommendations_title: "Personalized Recommendations",
  recommendations_desc: "Use your activity to tailor suggestions",
  notifications_title: "Notifications",
  notifications_desc: "New releases and recommendations",
  language_title: "Language",
  language_desc: "Choose your preferred display language",
  help_title: "Help",
  help_desc: "Get answers to common questions",
  help_button: "Open Guide",
  feedback_title: "Send Feedback",
  feedback_desc: "Tell us what you think",
  about_title: "About",
  about_desc: "Auravibe — Stream, discover and feel the rhythm",
  about_button: "View Details",
};

// Translates a single phrase via MyMemory Public API
async function translateWithPublicApi(
  text: string,
  targetLang: string,
  sourceLang = "en"
): Promise<string> {
  if (!text || targetLang === sourceLang) return text;
  const cacheKey = `${sourceLang}|${targetLang}|${text.toLowerCase().trim()}`;
  if (singlePhraseCache.has(cacheKey)) {
    return singlePhraseCache.get(cacheKey)!;
  }

  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${sourceLang}|${targetLang}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);

    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);

    if (res.ok) {
      const data = (await res.json()) as any;
      const translated = data?.responseData?.translatedText;
      if (
        translated &&
        typeof translated === "string" &&
        !translated.startsWith("MYMEMORY WARNING") &&
        !translated.includes("QUERY LENGTH LIMIT")
      ) {
        if (singlePhraseCache.size >= 1000) {
          const oldestKey = singlePhraseCache.keys().next().value;
          if (oldestKey) singlePhraseCache.delete(oldestKey);
        }
        singlePhraseCache.set(cacheKey, translated);
        return translated;
      }
    }
  } catch (err) {
    // Fallback if network or timeout
  }
  return text;
}

// Dynamically translates the entire UI dictionary via the Public Translation API
async function translateFullDictionary(targetLang: string): Promise<Record<string, string>> {
  if (targetLang === "en") return { ...ENGLISH_BASE_UI };

  if (dynamicTranslationsCache.has(targetLang)) {
    return dynamicTranslationsCache.get(targetLang)!;
  }

  const entries = Object.entries(ENGLISH_BASE_UI);
  const chunks: Array<{ keys: string[]; vals: string[] }> = [];
  let currentKeys: string[] = [];
  let currentVals: string[] = [];
  let currentLen = 0;

  // Chunk to stay well under MyMemory's 500-char limit (max 220 chars per batch)
  for (const [k, v] of entries) {
    if (currentLen + v.length > 220) {
      chunks.push({ keys: currentKeys, vals: currentVals });
      currentKeys = [];
      currentVals = [];
      currentLen = 0;
    }
    currentKeys.push(k);
    currentVals.push(v);
    currentLen += v.length + 3;
  }
  if (currentKeys.length > 0) {
    chunks.push({ keys: currentKeys, vals: currentVals });
  }

  const translatedMap: Record<string, string> = {};

  await Promise.all(
    chunks.map(async (chunk) => {
      try {
        const joined = chunk.vals.join(" \n ");
        const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(joined)}&langpair=en|${targetLang}`;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);

        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timeout);

        if (res.ok) {
          const data = (await res.json()) as any;
          const rawText = data?.responseData?.translatedText || "";
          if (
            !rawText.includes("QUERY LENGTH LIMIT") &&
            !rawText.includes("MYMEMORY WARNING")
          ) {
            const lines = rawText.split("\n").map((l: string) => l.trim());
            chunk.keys.forEach((key, idx) => {
              translatedMap[key] = lines[idx] || chunk.vals[idx];
            });
            return;
          }
        }
      } catch {}

      // Fallback per-key
      chunk.keys.forEach((key, idx) => {
        translatedMap[key] = chunk.vals[idx];
      });
    })
  );

  const finalResult = { ...ENGLISH_BASE_UI, ...translatedMap };
  dynamicTranslationsCache.set(targetLang, finalResult);
  return finalResult;
}

// 1. Dynamic Languages List from Public API (LibreTranslate / Public APIs)
router.get("/languages", async (_req, res) => {
  const now = Date.now();
  if (cachedLanguagesList && now - lastLanguageFetchTime < 10 * 60 * 1000) {
    return res.json(cachedLanguagesList);
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    const apiRes = await fetch("https://libretranslate.com/languages", {
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (apiRes.ok) {
      const data = (await apiRes.json()) as Array<{ code: string; name: string }>;
      const popularCodes = ["en", "tl", "es", "fr", "ja", "de", "it", "ko", "pt", "zh-Hans"];
      const popular = data
        .filter((l) => popularCodes.includes(l.code))
        .map((l) => ({
          code: l.code,
          name: l.name,
          native: l.name,
        }));

      if (popular.length > 0) {
        cachedLanguagesList = popular;
        lastLanguageFetchTime = now;
        return res.json(popular);
      }
    }
  } catch (err) {
    // API fallback if network unreachable
  }

  const fallback = [
    { code: "en", name: "English", native: "English" },
    { code: "tl", name: "Tagalog", native: "Filipino" },
    { code: "es", name: "Spanish", native: "Español" },
    { code: "fr", name: "French", native: "Français" },
    { code: "ja", name: "Japanese", native: "日本語" },
  ];
  return res.json(fallback);
});

// 2. Dynamic Translations from Public API
router.get("/translations", async (req, res) => {
  const lang = ((req.query.lang as string) || "en").toLowerCase();
  const translations = await translateFullDictionary(lang);
  return res.json(translations);
});

// 3. Real-time phrase translation via Public API
router.get("/translate", async (req, res) => {
  const rawText = String(req.query.text || "").trim().slice(0, 500);
  const to = String(req.query.to || "en").toLowerCase().replace(/[^a-z-]/g, "").slice(0, 10) || "en";
  const from = String(req.query.from || "en").toLowerCase().replace(/[^a-z-]/g, "").slice(0, 10) || "en";
  if (!rawText) return res.json({ translatedText: "" });

  const translated = await translateWithPublicApi(rawText, to, from);
  return res.json({ translatedText: translated, source: from, target: to });
});

export default router;
