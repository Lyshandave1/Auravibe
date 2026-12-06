import axios, { InternalAxiosRequestConfig } from "axios";

function getBackendUrl(): string {
  const envUrl = process.env.REACT_APP_BACKEND_URL;
  if (typeof window !== "undefined" && window.location) {
    const currentHost = window.location.hostname;
    if (currentHost && currentHost !== "localhost" && currentHost !== "127.0.0.1") {
      return `http://${currentHost}:5000`;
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
