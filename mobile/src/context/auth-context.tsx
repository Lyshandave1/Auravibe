import axios from "axios";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { TurboModuleRegistry } from "react-native";
import { api, getStoredToken, setStoredToken } from "@/lib/api";
import { clearUserCache } from "@/lib/cache";
import { User } from "@/types/api";

const GOOGLE_WEB_CLIENT_ID =
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ||
  "711929477090-s0631ngvj6369040a1ddsgq6mkosklnj.apps.googleusercontent.com";

const FIREBASE_WEB_API_KEY =
  process.env.EXPO_PUBLIC_FIREBASE_API_KEY || "AIzaSyDb7R6aX4r1KecZClHRETzoV7J7kbrGKxk";

/**
 * Exchanges a native Google OAuth ID token for a cryptographically signed Firebase ID token
 * (iss: https://securetoken.google.com/auravibe-72bbd), matching Desktop web auth 100%.
 */
async function exchangeGoogleTokenForFirebase(googleIdToken: string): Promise<string> {
  try {
    const res = await axios.post<{ idToken?: string }>(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
      {
        postBody: `id_token=${encodeURIComponent(googleIdToken)}&providerId=google.com`,
        requestUri: "https://auravibe-72bbd.firebaseapp.com",
        returnIdpCredential: true,
        returnSecureToken: true,
      },
      { timeout: 12000 }
    );
    if (res.data?.idToken) {
      return res.data.idToken;
    }
  } catch (err) {
    console.warn("[Auth] Firebase IDP exchange fallback to raw Google token:", err);
  }
  return googleIdToken;
}

type GoogleSignInModule = typeof import("@react-native-google-signin/google-signin");

let googleSignInModule: GoogleSignInModule | null = null;
try {
  if (TurboModuleRegistry.get("RNGoogleSignin")) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    googleSignInModule = require("@react-native-google-signin/google-signin") as GoogleSignInModule;
    googleSignInModule.GoogleSignin.configure({
      webClientId: GOOGLE_WEB_CLIENT_ID,
      offlineAccess: false,
      forceCodeForRefreshToken: false,
    });
  }
} catch {
  googleSignInModule = null;
}

export interface AuthActionResult {
  ok: boolean;
  cancelled?: boolean;
  error?: string;
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  signingIn: boolean;
  checkAuth: () => Promise<void>;
  signInWithGoogle: () => Promise<AuthActionResult>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  signingIn: false,
  checkAuth: async () => {},
  signInWithGoogle: async () => ({ ok: false }),
  logout: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [signingIn, setSigningIn] = useState(false);

  const checkAuth = useCallback(async () => {
    try {
      const token = await getStoredToken();
      if (!token) {
        setUser(null);
        return;
      }
      const res = await api.get<User>("/auth/me");
      setUser(res.data || null);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  /**
   * 100% Native In-App Google Sign-In & Switch Account (ZERO browser popup).
   * Always signs out the cached native Google account first so Android's
   * native account picker sheet pops up inside the app.
   */
  const signInWithGoogle = useCallback(async (): Promise<AuthActionResult> => {
    if (!googleSignInModule) {
      return {
        ok: false,
        error: "Google Sign-In requires the native Auravibe APK build.",
      };
    }
    const { GoogleSignin, isSuccessResponse, isCancelledResponse, statusCodes } = googleSignInModule;
    setSigningIn(true);
    try {
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      // Ensure the native account picker always opens for Switch Account
      try {
        await GoogleSignin.signOut();
      } catch {}

      const response = await GoogleSignin.signIn();
      if (isCancelledResponse && isCancelledResponse(response)) {
        return { ok: false, cancelled: true };
      }
      if (!isSuccessResponse(response)) {
        return { ok: false, cancelled: true };
      }

      let idToken = response.data.idToken;
      if (!idToken) {
        try {
          const tokens = await GoogleSignin.getTokens();
          idToken = tokens.idToken;
        } catch {}
      }
      if (!idToken) {
        return {
          ok: false,
          error: "Google did not return an ID token. Please try again.",
        };
      }

      const authToken = await exchangeGoogleTokenForFirebase(idToken);

      const res = await api.post<User & { session_token?: string }>("/auth/google", {
        idToken: authToken,
        credential: authToken,
      });

      const sessionToken = res.data?.session_token;
      if (!sessionToken) {
        return {
          ok: false,
          error: "Server did not return a session token.",
        };
      }

      await clearUserCache();
      await setStoredToken(sessionToken);
      setUser(res.data);
      return { ok: true };
    } catch (err: any) {
      const code = String(err?.code || "");
      if (code === String(statusCodes?.SIGN_IN_CANCELLED || "SIGN_IN_CANCELLED")) {
        return { ok: false, cancelled: true };
      }
      const serverDetail = err?.response?.data?.detail;
      const msg =
        (typeof serverDetail === "string" && serverDetail) ||
        err?.message ||
        "Google Sign-In failed. Please try again.";
      console.warn("[Auth] Native Google Sign-In error:", msg);
      return { ok: false, error: msg };
    } finally {
      setSigningIn(false);
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post("/auth/logout");
    } catch {}
    try {
      if (googleSignInModule) {
        await googleSignInModule.GoogleSignin.signOut();
      }
    } catch {}
    await setStoredToken(null);
    await clearUserCache();
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ user, loading, signingIn, checkAuth, signInWithGoogle, logout }),
    [user, loading, signingIn, checkAuth, signInWithGoogle, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
