import { createContext, useContext, useState, useEffect, useCallback } from "react";
import { api } from "@/lib/api";

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const u = localStorage.getItem("av_user_cache");
      return u ? JSON.parse(u) : null;
    } catch { return null; }
  });
  const [loading, setLoading] = useState(!user && !!localStorage.getItem("av_token"));

  const authUrl = useCallback((mode = "signin") => {
    const redirect = window.location.origin + "/";
    const state = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    sessionStorage.setItem("emergent_oauth_state", state);

    const params = new URLSearchParams({ redirect, state });
    if (mode === "switch") params.set("prompt", "select_account");
    return `https://auth.emergentagent.com/?${params.toString()}`;
  }, []);

  const checkAuth = useCallback(async () => {
    try {
      const res = await api.get("/auth/me");
      setUser(res.data);
      try { localStorage.setItem("av_user_cache", JSON.stringify(res.data)); } catch {}
    } catch {
      setUser(null);
      localStorage.removeItem("av_user_cache");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // CRITICAL: If returning from OAuth callback, skip the /me check.
    const params = new URLSearchParams(window.location.search);
    if (window.location.hash?.includes("session_id=") || params.has("session_id")) {
      setLoading(false);
      return;
    }
    checkAuth();
  }, [checkAuth]);

  const loginWithPopup = useCallback(() => {
    return new Promise((resolve, reject) => {
      const redirect = window.location.origin + "/";
      const state = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      sessionStorage.setItem("emergent_oauth_state", state);

      const params = new URLSearchParams({ redirect, state });
      const targetUrl = `https://auth.emergentagent.com/?${params.toString()}`;

      // On mobile browsers (phones/tablets), popup windows are heavily restricted or blocked by Chrome/Safari.
      // Perform a direct full-page redirect so Google login and AuthCallback work reliably on all mobile devices.
      const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || window.innerWidth < 768;
      if (isMobile) {
        window.location.href = targetUrl;
        return;
      }

      const width = 510;
      const height = 600;
      const left = window.screenX + (window.outerWidth - width) / 2;
      const top = window.screenY + (window.outerHeight - height) / 2;

      const popup = window.open(
        targetUrl,
        "AuraVibeSignIn",
        `width=${width},height=${height},left=${left},top=${top},status=no,menubar=no,toolbar=no,resizable=no,scrollbars=no`
      );

      if (!popup || popup.closed || typeof popup.closed === "undefined") {
        window.location.href = targetUrl;
        return;
      }

      let isFinished = false;

      const messageHandler = async (event) => {
        if (event.origin !== window.location.origin) return;
        if (event.data?.type === "EMERGENT_AUTH_SUCCESS" && event.data?.sessionId) {
          isFinished = true;
          window.removeEventListener("message", messageHandler);
          try { popup.close(); } catch {}
          try {
            const res = await api.post("/auth/session", {}, { headers: { "X-Session-ID": event.data.sessionId } });
            if (res.data?.session_token) {
              localStorage.setItem("av_token", res.data.session_token);
            }
            setUser(res.data);
            try { localStorage.setItem("av_user_cache", JSON.stringify(res.data)); } catch {}
            resolve(true);
          } catch {
            await checkAuth();
            resolve(true);
          }
        }
      };
      window.addEventListener("message", messageHandler);

      const timer = setInterval(async () => {
        if (isFinished) {
          clearInterval(timer);
          window.removeEventListener("message", messageHandler);
          return;
        }

        let isClosed = false;
        try { isClosed = popup.closed; } catch { /* COOP safe catch */ }

        if (isClosed) {
          isFinished = true;
          clearInterval(timer);
          window.removeEventListener("message", messageHandler);
          await checkAuth();
          resolve(true);
          return;
        }

        try {
          let href = "";
          try { href = popup.location?.href || ""; } catch { /* cross-origin safe */ }

          if (href && href.includes("session_id=")) {
            isFinished = true;
            clearInterval(timer);
            window.removeEventListener("message", messageHandler);

            const urlObj = new URL(href);
            const hash = urlObj.hash || "";
            const hashMatch = hash.match(/session_id=([^&]+)/);
            const sessionId = urlObj.searchParams.get("session_id") || (hashMatch ? decodeURIComponent(hashMatch[1]) : null);

            try { popup.close(); } catch {}

            if (sessionId) {
              try {
                const res = await api.post("/auth/session", {}, { headers: { "X-Session-ID": sessionId } });
                if (res.data?.session_token) {
                  localStorage.setItem("av_token", res.data.session_token);
                }
                setUser(res.data);
                try { localStorage.setItem("av_user_cache", JSON.stringify(res.data)); } catch {}
                resolve(true);
              } catch {
                await checkAuth();
                resolve(true);
              }
            } else {
              await checkAuth();
              resolve(true);
            }
          }
        } catch {
          // Cross-origin safe ignore
        }
      }, 250);
    });
  }, [checkAuth]);

  const logout = useCallback(async () => {
    try {
      await api.post("/auth/logout");
    } catch { /* noop */ }
    localStorage.removeItem("av_token");
    localStorage.removeItem("av_user_cache");
    setUser(null);
  }, []);

  const switchAccount = useCallback(async () => {
    return new Promise((resolve) => {
      const redirect = window.location.origin + "/";
      const state = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      sessionStorage.setItem("emergent_oauth_state", state);

      const params = new URLSearchParams({ redirect, state, prompt: "select_account" });
      const targetUrl = `https://auth.emergentagent.com/?${params.toString()}`;

      const width = 510;
      const height = 600;
      const left = window.screenX + (window.outerWidth - width) / 2;
      const top = window.screenY + (window.outerHeight - height) / 2;

      const popup = window.open(
        targetUrl,
        "AuraVibeSwitchAccount",
        `width=${width},height=${height},left=${left},top=${top},status=no,menubar=no,toolbar=no,resizable=no,scrollbars=no`
      );

      if (!popup || popup.closed || typeof popup.closed === "undefined") {
        window.location.href = targetUrl;
        return;
      }

      let isFinished = false;

      const timer = setInterval(async () => {
        if (isFinished) return;
        
        let isClosed = false;
        try { isClosed = popup.closed; } catch { /* COOP catch */ }

        if (isClosed) {
          isFinished = true;
          clearInterval(timer);
          await checkAuth();
          resolve(true);
          return;
        }

        try {
          let href = "";
          try { href = popup.location?.href || ""; } catch { /* cross-origin safe */ }

          if (href && href.includes("session_id=")) {
            isFinished = true;
            clearInterval(timer);

            const urlObj = new URL(href);
            const hash = urlObj.hash || "";
            const hashMatch = hash.match(/session_id=([^&]+)/);
            const sessionId = urlObj.searchParams.get("session_id") || (hashMatch ? decodeURIComponent(hashMatch[1]) : null);

            popup.close();

            if (sessionId) {
              try {
                const res = await api.post("/auth/session", {}, { headers: { "X-Session-ID": sessionId } });
                if (res.data?.session_token) {
                  localStorage.setItem("av_token", res.data.session_token);
                }
                setUser(res.data);
                try { localStorage.setItem("av_user_cache", JSON.stringify(res.data)); } catch {}
                resolve(true);
              } catch {
                await checkAuth();
                resolve(true);
              }
            } else {
              await checkAuth();
              resolve(true);
            }
          }
        } catch {
          // Cross-origin safe ignore
        }
      }, 150);
    });
  }, [checkAuth]);

  return (
    <AuthContext.Provider value={{ user, setUser, loading, checkAuth, logout, switchAccount, authUrl, loginWithPopup }}>
      {children}
    </AuthContext.Provider>
  );
}
