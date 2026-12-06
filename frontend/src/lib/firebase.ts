import { initializeApp, getApps, getApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  User as FirebaseUser,
} from "firebase/auth";

export const firebaseConfig = {
  apiKey: "AIzaSyDb7R6aX4r1KecZClHRETzoV7J7kbrGKxk",
  authDomain: "auravibe-72bbd.firebaseapp.com",
  projectId: "auravibe-72bbd",
  storageBucket: "auravibe-72bbd.firebasestorage.app",
  messagingSenderId: "711929477090",
  appId: "1:711929477090:web:cd4b37f3679796c7022bbb",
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
