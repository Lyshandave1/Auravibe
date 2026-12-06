import axios, { InternalAxiosRequestConfig } from "axios";

function getBackendUrl(): string {
  if (typeof window !== "undefined" && window.location) {
    const { hostname, protocol, origin } = window.location;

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

export const BACKEND_URL = getBackendUrl();
export const API = `${BACKEND_URL}/api`;

export const api = axios.create({
  baseURL: API,
  withCredentials: true,
});

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const t = localStorage.getItem("av_token");
  if (t && config.headers) {
    config.headers.Authorization = `Bearer ${t}`;
  }
  return config;
});

export function resolveUrl(url?: string): string {
  if (!url) return "";
  if (url.startsWith("http")) return url;
  return `${BACKEND_URL}${url}`;
}
