import { createContext, useContext, useState, useEffect, useCallback } from "react";
import { api } from "@/lib/api";

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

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
    } catch {
      setUser(null);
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

  const logout = useCallback(async (mode = "home") => {
    try {
      await api.post("/auth/logout");
    } catch { /* noop */ }
    localStorage.removeItem("av_token");
    setUser(null);

    if (mode === "switch") {
      window.location.href = authUrl("switch");
      return;
    }

    window.location.href = window.location.origin + "/";
  }, [authUrl]);

  const switchAccount = useCallback(() => logout("switch"), [logout]);

  return (
    <AuthContext.Provider value={{ user, setUser, loading, checkAuth, logout, switchAccount }}>
      {children}
    </AuthContext.Provider>
  );
}
