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

export function resolveUrl(url?: string | null): string {
  if (!url) return "";
  const trimmed = url.trim();
  if (!trimmed || PLACEHOLDER_IMG_RE.test(trimmed)) return "";
  if (/^https?:\/\//i.test(trimmed)) {
    // Upgrade small Apple artwork thumbnails (30x30 / 60x60 / 100x100) to crisp 600x600
    return trimmed.replace(/\/(?:30x30|60x60|100x100)bb\.(jpg|png|webp)(\?.*)?$/i, "/600x600bb.$1$2");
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
