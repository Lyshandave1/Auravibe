import axios, { InternalAxiosRequestConfig } from "axios";

function getBackendUrl(): string {
  if (typeof window !== "undefined" && window.location) {
    const { hostname, protocol } = window.location;

    // 1. Local development (localhost / 127.0.0.1) -> always connect to local backend
    if (hostname === "localhost" || hostname === "127.0.0.1") {
      const localOverride = (process.env.REACT_APP_LOCAL_BACKEND_URL || "").trim();
      if (localOverride) return localOverride;

      const envUrl = (process.env.REACT_APP_BACKEND_URL || "").trim().replace(/\/+$/, "");
      if (envUrl && (envUrl.includes("localhost") || envUrl.includes("127.0.0.1"))) {
        return envUrl;
      }
      return "http://localhost:5000";
    }

    // 2. Local LAN access (e.g. mobile testing on 192.168.x.x)
    if (protocol === "http:" && /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname)) {
      return `http://${hostname}:5000`;
    }

    // 3. Remote/Production deployment (e.g. Vercel)
    const envUrl = (process.env.REACT_APP_BACKEND_URL || "").trim().replace(/\/+$/, "");
    if (envUrl && !envUrl.includes("localhost") && !envUrl.includes("127.0.0.1")) {
      return envUrl;
    }

    // Default to production Railway backend for any web deployment
    return "https://auravibe-production-3bb1.up.railway.app";
  }

  const envUrl = (process.env.REACT_APP_BACKEND_URL || "").trim().replace(/\/+$/, "");
  return envUrl || "https://auravibe-production-3bb1.up.railway.app";
}

function getApiBaseUrl(backendUrl: string): string {
  if (typeof window !== "undefined" && window.location) {
    const { hostname, protocol } = window.location;
    const isLocalHost =
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname);

    // On HTTPS web deployments (Vercel / custom domain), route JSON API calls through
    // the same-origin /api rewrite proxy so auth cookies are first-party (never blocked
    // by iOS Safari ITP, Brave Shields, or Firefox ETP) and zero CORS preflights occur.
    // Binary audio streams (/api/music/stream, /api/files) still use BACKEND_URL via resolveUrl().
    if (!isLocalHost && protocol === "https:" && process.env.REACT_APP_USE_API_PROXY !== "false") {
      return "/api";
    }
  }
  return `${backendUrl}/api`;
}

export const BACKEND_URL = getBackendUrl();
export const API = getApiBaseUrl(BACKEND_URL);

const CLIENT_TIMEZONE = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
})();

export function getActiveRegionCode(): string {
  try {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const override = (params.get("country") || params.get("cc") || "").trim().toUpperCase();
      if (/^[A-Z]{2}$/.test(override)) return override;
    }
    const stored = (localStorage.getItem("av_region_cc") || "").trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(stored)) return stored;
  } catch {}
  if (/Manila|Philippines/i.test(CLIENT_TIMEZONE)) return "PH";
  if (/^America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Detroit)/i.test(CLIENT_TIMEZONE))
    return "US";
  if (/^America\/(Toronto|Vancouver)/i.test(CLIENT_TIMEZONE)) return "CA";
  if (/^Europe\/London/i.test(CLIENT_TIMEZONE)) return "GB";
  if (/^Asia\/Tokyo/i.test(CLIENT_TIMEZONE)) return "JP";
  if (/^Asia\/Seoul/i.test(CLIENT_TIMEZONE)) return "KR";
  return "PH";
}

export function setActiveRegionCode(code?: string, countryName?: string): void {
  const clean = (code || "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(clean)) return;
  try {
    localStorage.setItem("av_region_cc", clean);
    if (countryName) localStorage.setItem("av_user_country", countryName);
  } catch {}
}

export const api = axios.create({
  baseURL: API,
  withCredentials: true,
});

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (config.headers) {
    const t = localStorage.getItem("av_token");
    if (t) config.headers.Authorization = `Bearer ${t}`;
    if (CLIENT_TIMEZONE) config.headers["X-Client-Timezone"] = CLIENT_TIMEZONE;
  }
  if (typeof window !== "undefined") {
    const urlParams = new URLSearchParams(window.location.search);
    const countryOverride = (urlParams.get("country") || urlParams.get("cc") || "")
      .trim()
      .toUpperCase();
    if (/^[A-Z]{2}$/.test(countryOverride)) {
      config.params = { ...(config.params || {}), country: countryOverride };
    }
  }
  return config;
});

export function resolveUrl(url?: string): string {
  if (!url) return "";
  if (url.startsWith("http")) return url;
  return `${BACKEND_URL}${url}`;
}

const CATEGORY_STORAGE_PREFIX = "av_categories_v8_";
const CATEGORY_REVALIDATE_MS = 10 * 60 * 1000;
const memoryCategoriesByRegion = new Map<string, { items: any[]; fetchedAt: number }>();
const inFlightCategoriesByRegion = new Map<string, Promise<any[]>>();

function purgeLegacyCategoryStorage(cc: string): void {
  try {
    localStorage.removeItem("av_categories");
    localStorage.removeItem("av_discovered_category_arts");
    localStorage.removeItem(`av_categories_v3_${cc}`);
    localStorage.removeItem(`av_discovered_category_arts_v3_${cc}`);
    localStorage.removeItem(`av_categories_v5_${cc}`);
    localStorage.removeItem(`av_categories_v6_${cc}`);
    localStorage.removeItem(`av_categories_v7_${cc}`);
  } catch {}
}

export function getCachedCategoriesSync(): any[] {
  const cc = getActiveRegionCode();
  const mem = memoryCategoriesByRegion.get(cc);
  if (mem && mem.items.length > 0) return mem.items;
  try {
    purgeLegacyCategoryStorage(cc);
    const saved = localStorage.getItem(`${CATEGORY_STORAGE_PREFIX}${cc}`);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        // fetchedAt: 0 ensures fetchStableCategories() revalidates live charts once on a new session
        memoryCategoriesByRegion.set(cc, { items: parsed, fetchedAt: 0 });
        return parsed;
      }
    }
  } catch {}
  return [];
}

export function fetchStableCategories(forceRefresh = false): Promise<any[]> {
  const cc = getActiveRegionCode();
  purgeLegacyCategoryStorage(cc);

  const mem = memoryCategoriesByRegion.get(cc);
  if (
    !forceRefresh &&
    mem &&
    mem.items.length > 0 &&
    mem.fetchedAt > 0 &&
    Date.now() - mem.fetchedAt < CATEGORY_REVALIDATE_MS
  ) {
    return Promise.resolve(mem.items);
  }

  const active = inFlightCategoriesByRegion.get(cc);
  if (active && !forceRefresh) return active;

  const req = api
    .get("/music/categories", { params: forceRefresh ? { refresh: "true" } : undefined })
    .then((res) => {
      const valid = Array.isArray(res.data) ? res.data.filter((c: any) => c && c.name) : [];
      if (valid.length > 0) {
        const resolvedCc = getActiveRegionCode();
        memoryCategoriesByRegion.set(resolvedCc, { items: valid, fetchedAt: Date.now() });
        try {
          localStorage.setItem(`${CATEGORY_STORAGE_PREFIX}${resolvedCc}`, JSON.stringify(valid));
        } catch {}
      }
      return valid;
    })
    .catch(() => getCachedCategoriesSync())
    .finally(() => {
      inFlightCategoriesByRegion.delete(cc);
    });

  inFlightCategoriesByRegion.set(cc, req);
  return req;
}
