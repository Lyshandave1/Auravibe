import axios, { InternalAxiosRequestConfig } from "axios";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const PROD_BACKEND = "https://auravibe-production-3bb1.up.railway.app";
const TOKEN_KEY = "av_mobile_token";

function getBackendUrl(): string {
  const envUrl = (process.env.EXPO_PUBLIC_BACKEND_URL || "").trim().replace(/\/+$/, "");
  if (envUrl) return envUrl;

  // In Expo development (__DEV__), connect to the same local backend (:5000) as Desktop
  // so mobile gets identical studio YRC word-sync lyrics, streams, and ~5ms LAN speed.
  if (typeof __DEV__ !== "undefined" && __DEV__) {
    const hostUri =
      Constants.expoConfig?.hostUri ||
      (Constants as any).manifest2?.extra?.expoGo?.debuggerHost ||
      (Constants as any).manifest?.debuggerHost ||
      "";
    const host = hostUri.split(":")[0]?.trim();
    if (host && host !== "localhost" && host !== "127.0.0.1") {
      return `http://${host}:5000`;
    }
    if (Platform.OS === "android") {
      return "http://10.0.2.2:5000";
    }
    return "http://localhost:5000";
  }

  return PROD_BACKEND;
}

export const BACKEND_URL = getBackendUrl();
export const API_URL = `${BACKEND_URL}/api`;

let cachedToken: string | null = null;

export async function getStoredToken(): Promise<string | null> {
  if (cachedToken) return cachedToken;
  try {
    if (Platform.OS === "web") {
      cachedToken = typeof window !== "undefined" ? window.localStorage.getItem(TOKEN_KEY) : null;
    } else {
      cachedToken = await SecureStore.getItemAsync(TOKEN_KEY);
    }
    return cachedToken;
  } catch {
    return null;
  }
}

export async function setStoredToken(token: string | null): Promise<void> {
  cachedToken = token;
  try {
    if (Platform.OS === "web") {
      if (typeof window !== "undefined") {
        if (token) window.localStorage.setItem(TOKEN_KEY, token);
        else window.localStorage.removeItem(TOKEN_KEY);
      }
      return;
    }
    if (token) {
      await SecureStore.setItemAsync(TOKEN_KEY, token);
    } else {
      await SecureStore.deleteItemAsync(TOKEN_KEY);
    }
  } catch {}
}

export const api = axios.create({
  baseURL: API_URL,
  timeout: 25000,
});

api.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
  const token = await getStoredToken();
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && config.headers) {
      config.headers["X-Client-Timezone"] = tz;
    }
  } catch {}
  return config;
});

const PLACEHOLDER_IMG_RE =
  /d41d8cd98f00b204e9800998ecf8427e|\/(?:cover|artist)\/\/|\/(?:cover|artist)\/\d+x\d+/i;

export type ImageSizeTier = "card" | "avatar" | "full";

/**
 * Resolves and right-sizes CDN image URLs for mobile:
 * - "card" (default): 300x300 Apple / 250x250 Deezer (~10–37KB, ~45ms) — unified cache key across rows, albums & cards
 * - "avatar": 250x250 Deezer / 200x200 Apple (~10–20KB, ~42ms) — 18x smaller than 1000x1000
 * - "full": 600x600 Apple / 500x500 Deezer (~41–120KB) — crisp for Now Playing & Hero banners
 */
export function resolveUrl(url?: string | null, tier: ImageSizeTier = "card"): string {
  if (!url) return "";
  const trimmed = url.trim();
  if (!trimmed || PLACEHOLDER_IMG_RE.test(trimmed)) return "";
  if (trimmed.startsWith("file://")) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    const appleSize = tier === "full" ? "600x600bb" : tier === "avatar" ? "200x200bb" : "300x300bb";
    const deezerSize = tier === "full" ? "500x500" : "250x250";

    // Right-size Apple Music / iTunes artwork (mzstatic.com) & request native WebP (~2.5x smaller than JPEG)
    if (/mzstatic\.com/i.test(trimmed)) {
      return trimmed.replace(
        /\/\d+x\d+bb\.(jpg|jpeg|png|webp)(\?.*)?$/i,
        `/${appleSize}.webp$2`
      );
    }

    // Right-size Deezer artist & cover artwork (dzcdn.net)
    if (/dzcdn\.net/i.test(trimmed)) {
      return trimmed.replace(
        /\/\d+x\d+(-\d+-\d+-\d+-\d+)?\.(jpg|jpeg|png|webp)(\?.*)?$/i,
        `/${deezerSize}$1.$2$3`
      );
    }

    return trimmed;
  }
  if (trimmed.startsWith("/")) return `${BACKEND_URL}${trimmed}`;
  return "";
}

export function formatDuration(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
}
