import { initializeApp, getApps, getApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  User as FirebaseUser,
} from "firebase/auth";

// Resolve authDomain: in production on custom domain or Vercel, use same-origin to prevent
// cross-origin storage partitioning and Brave Shields / Safari ITP blocks via Vercel proxy rewrite
const resolveAuthDomain = (): string => {
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host && host !== "localhost" && host !== "127.0.0.1") {
      return window.location.host;
    }
  }
  return process.env.REACT_APP_FIREBASE_AUTH_DOMAIN || "auravibe-72bbd.firebaseapp.com";
};

export const firebaseConfig = {
  apiKey: process.env.REACT_APP_FIREBASE_API_KEY || "AIzaSyDb7R6aX4r1KecZClHRETzoV7J7kbrGKxk",
  authDomain: resolveAuthDomain(),
  projectId: process.env.REACT_APP_FIREBASE_PROJECT_ID || "auravibe-72bbd",
  storageBucket: process.env.REACT_APP_FIREBASE_STORAGE_BUCKET || "auravibe-72bbd.firebasestorage.app",
  messagingSenderId: process.env.REACT_APP_FIREBASE_MESSAGING_SENDER_ID || "711929477090",
  appId: process.env.REACT_APP_FIREBASE_APP_ID || "1:711929477090:web:cd4b37f3679796c7022bbb",
};

export const isFirebaseConfigured = true;

// Initialize Firebase App safely (avoid duplicate initialization in React Fast Refresh)
const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: "select_account",
});

export interface FirebaseSignInResult {
  user: FirebaseUser;
  idToken: string;
}

export async function signInWithGooglePopup(): Promise<FirebaseSignInResult> {
  const result = await signInWithPopup(auth, googleProvider);
  const idToken = await result.user.getIdToken();

  return {
    user: result.user,
    idToken,
  };
}

export async function firebaseSignOut(): Promise<void> {
  try {
    await signOut(auth);
  } catch (err) {
    console.warn("Firebase sign out error:", err);
  }
}
