import axios from "axios";

// Dynamically determine the backend URL so access from LAN / phone (e.g. 192.168.100.6) works seamlessly
function getBackendUrl() {
  const envUrl = process.env.REACT_APP_BACKEND_URL;
  if (typeof window !== "undefined" && window.location) {
    const currentHost = window.location.hostname;
    // If accessing via LAN IP (e.g., 192.168.x.x), use that IP with backend port 5000
    if (currentHost && currentHost !== "localhost" && currentHost !== "127.0.0.1") {
      return `http://${currentHost}:5000`;
    }
  }
  return envUrl || "http://localhost:5000";
}

const BACKEND_URL = getBackendUrl();
export const API = `${BACKEND_URL}/api`;

export const api = axios.create({
  baseURL: API,
  withCredentials: true,
});

api.interceptors.request.use((config) => {
  const t = localStorage.getItem("av_token");
  if (t) config.headers.Authorization = `Bearer ${t}`;
  return config;
});

export function resolveUrl(url) {
  if (!url) return "";
  if (url.startsWith("http")) return url;
  return `${BACKEND_URL}${url}`;
}
