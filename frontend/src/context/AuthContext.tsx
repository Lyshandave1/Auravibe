import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  ReactNode,
} from "react";
import { api } from "@/lib/api";
import { User } from "@/types/api";
import { signInWithGooglePopup, firebaseSignOut, isFirebaseConfigured } from "@/lib/firebase";
import { toast } from "sonner";

export interface AuthContextType {
  user: User | null;
  setUser: React.Dispatch<React.SetStateAction<User | null>>;
  loading: boolean;
  checkAuth: () => Promise<void>;
  logout: () => Promise<void>;
  loginWithPopup: () => Promise<boolean>;
  loginAsGuest: () => Promise<boolean>;
  loginWithGoogleCredential: (credential: string) => Promise<boolean>;
  authUrl: (mode?: string) => string;
  switchAccount: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => {
    try {
      const u = localStorage.getItem("av_user_cache");
      return u ? JSON.parse(u) : null;
    } catch {
      return null;
    }
  });

  const [loading, setLoading] = useState<boolean>(!user && !!localStorage.getItem("av_token"));

  const checkAuth = useCallback(async () => {
    const savedToken = localStorage.getItem("av_token");
    if (!savedToken) {
      setUser(null);
      localStorage.removeItem("av_user_cache");
      setLoading(false);
      return;
    }

    try {
      const res = await api.get<User>("/auth/me");
      setUser(res.data);
      try {
        localStorage.setItem("av_user_cache", JSON.stringify(res.data));
      } catch {}
    } catch (error: any) {
      // ONLY log out if the backend definitively returns 401 Unauthorized (session expired or invalid)
      if (error?.response?.status === 401) {
        setUser(null);
        localStorage.removeItem("av_token");
        localStorage.removeItem("av_user_cache");
      } else {
        // If it was a network abort, reload cancel, or temporary timeout from spamming refresh:
        // Keep the authenticated user state intact using the cached credentials!
        const cached = localStorage.getItem("av_user_cache");
        if (cached) {
          try {
            setUser(JSON.parse(cached));
          } catch {}
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  const loginWithGoogleCredential = useCallback(async (credential: string): Promise<boolean> => {
    try {
      const res = await api.post("/auth/google", { credential });
      if (res.data?.session_token) {
        localStorage.setItem("av_token", res.data.session_token);
      }
      setUser(res.data);
      try {
        localStorage.setItem("av_user_cache", JSON.stringify(res.data));
      } catch {}
      return true;
    } catch (error) {
      console.error("Google sign in error:", error);
      return false;
    }
  }, []);

  const loginAsGuest = useCallback(async (): Promise<boolean> => {
    try {
      const res = await api.post("/auth/session", { token: "demo_google_session" });
      if (res.data?.session_token) {
        localStorage.setItem("av_token", res.data.session_token);
      }
      setUser(res.data);
      try {
        localStorage.setItem("av_user_cache", JSON.stringify(res.data));
      } catch {}
      return true;
    } catch (err) {
      console.error("Guest login error:", err);
      return false;
    }
  }, []);

  const loginWithPopup = useCallback(async (): Promise<boolean> => {
    try {
      if (isFirebaseConfigured) {
        // 1. Authenticate with Firebase Google Popup
        const { idToken } = await signInWithGooglePopup();

        // 2. Send verified ID Token to backend to establish session and sync PostgreSQL profile
        const res = await api.post("/auth/google", { idToken });
        if (res.data?.session_token) {
          localStorage.setItem("av_token", res.data.session_token);
        }
        setUser(res.data);
        try {
          localStorage.setItem("av_user_cache", JSON.stringify(res.data));
        } catch {}
        return true;
      } else {
        return loginAsGuest();
      }
    } catch (error: any) {
      if (
        error?.code === "auth/popup-closed-by-user" ||
        error?.code === "auth/cancelled-popup-request"
      ) {
        console.info("Google Sign-In popup closed by user.");
        return false;
      }
      if (error?.code === "auth/popup-blocked") {
        console.warn("Popup blocked by browser.");
        toast.warning("Pop-up blocked. Turn off Brave Shields or allow pop-ups, or continue as Guest.");
        return loginAsGuest();
      }
      if (
        error?.code === "auth/missing-initial-state" ||
        (typeof error?.message === "string" && error.message.toLowerCase().includes("initial state"))
      ) {
        console.warn("Storage partitioned / missing initial state (e.g. Brave Shields enabled).");
        toast.info("Browser privacy shields blocked third-party state. Signing in as Guest...");
        return loginAsGuest();
      }
      if (error?.code === "auth/unauthorized-domain") {
        console.warn("Domain not yet authorized in Firebase Console. Connecting via Demo Listener session.");
        toast.info("Notice: To enable Google popup, add auravibe-app.vercel.app in Firebase Console. Signing in as Guest...");
        return loginAsGuest();
      }
      console.error("Login error:", error);
      toast.info("Signing in as Guest demo session...");
      return loginAsGuest();
    }
  }, [loginAsGuest]);

  const authUrl = useCallback((_mode = "signin") => {
    return window.location.origin + "/login";
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post("/auth/logout");
    } catch {}
    await firebaseSignOut();
    localStorage.removeItem("av_token");
    localStorage.removeItem("av_user_cache");
    setUser(null);
  }, []);

  const switchAccount = useCallback(async () => {
    await logout();
    await loginWithPopup();
  }, [logout, loginWithPopup]);

  return (
    <AuthContext.Provider
      value={{
        user,
        setUser,
        loading,
        checkAuth,
        logout,
        loginWithPopup,
        loginAsGuest,
        loginWithGoogleCredential,
        authUrl,
        switchAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
