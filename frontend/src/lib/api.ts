import axios, { InternalAxiosRequestConfig } from "axios";

function getBackendUrl(): string {
  const envUrl = (process.env.REACT_APP_BACKEND_URL || "").trim().replace(/\/+$/, "");

  // 1. If a production/remote backend URL is explicitly configured, always use it
  if (envUrl && !envUrl.includes("localhost") && !envUrl.includes("127.0.0.1")) {
    return envUrl;
  }

  if (typeof window !== "undefined" && window.location) {
    const { hostname, protocol, origin } = window.location;

    // 2. If running on HTTPS production (e.g. Vercel) without a separate backend URL, use same-origin
    if (protocol === "https:" && hostname !== "localhost" && hostname !== "127.0.0.1") {
      return origin;
    }

    // 3. Local LAN access over HTTP (e.g. 192.168.x.x)
    if (hostname && hostname !== "localhost" && hostname !== "127.0.0.1") {
      return `http://${hostname}:5000`;
    }
  }

  return envUrl || "http://localhost:5000";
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
