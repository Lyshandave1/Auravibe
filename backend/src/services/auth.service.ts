import { OAuth2Client } from "google-auth-library";
import { db } from "../db/index.js";
import { users, userSessions, userSettings } from "../db/schema.js";
import { eq } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
import crypto from "crypto";
import axios from "axios";
import NodeCache from "node-cache";

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
const certCache = new NodeCache({ stdTTL: 21600 }); // 6 hours cache

export interface AuthUserData {
  googleId: string;
  email: string;
  name: string;
  picture: string;
  provider?: string;
}

/**
 * Fetches Google Secure Token x509 public certificates for Firebase ID token verification
 */
async function getFirebasePublicCertificates(): Promise<Record<string, string>> {
  const cached = certCache.get<Record<string, string>>("firebase_certs");
  if (cached) return cached;

  try {
    const response = await axios.get<Record<string, string>>(
      "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com",
      { timeout: 5000 }
    );
    certCache.set("firebase_certs", response.data);
    return response.data;
  } catch (err) {
    console.warn("Failed to fetch Firebase public certs:", err);
    return {};
  }
}

/**
 * Verifies Firebase ID Token cryptographically using Google public certs
 */
async function verifyFirebaseIdToken(token: string): Promise<AuthUserData | null> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;

    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf-8"));
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf-8"));

    const projectId = process.env.FIREBASE_PROJECT_ID || "auravibe-72bbd";

    // Basic claim validations
    const now = Math.floor(Date.now() / 1000);
    if (payload.exp && payload.exp < now) {
      throw new Error("Firebase ID token has expired");
    }

    if (payload.iss && !payload.iss.startsWith("https://securetoken.google.com/")) {
      return null; // Not a Firebase token, might be direct Google OAuth
    }

    if (payload.aud && payload.aud !== projectId && process.env.NODE_ENV === "production") {
      throw new Error(`Token audience '${payload.aud}' does not match project '${projectId}'`);
    }

    // Cryptographic signature verification with Google public key (mandatory)
    if (!header.kid) {
      throw new Error("Missing key ID (kid) in Firebase token header");
    }
    const certs = await getFirebasePublicCertificates();
    const cert = certs[header.kid];
    if (!cert) {
      throw new Error("Unknown or expired signing key (kid) in Firebase token");
    }
    const verifier = crypto.createVerify("RSA-SHA256");
    verifier.update(`${parts[0]}.${parts[1]}`);
    const isValid = verifier.verify(cert, parts[2], "base64url");
    if (!isValid) {
      throw new Error("Invalid Firebase token signature");
    }

    if (!payload.email) {
      throw new Error("Token payload does not contain an email");
    }

    return {
      googleId: payload.sub || payload.user_id,
      email: payload.email,
      name: payload.name || payload.email.split("@")[0] || "Auravibe Listener",
      picture: payload.picture || "",
      provider: "firebase",
    };
  } catch (error) {
    console.error("Firebase ID token verification failed:", error);
    throw error;
  }
}

/**
 * Verifies standard Google OAuth2 ID Token or Firebase ID token
 */
export async function verifyGoogleToken(idToken: string): Promise<AuthUserData> {
  // 1. First attempt Firebase ID Token verification
  try {
    const firebaseData = await verifyFirebaseIdToken(idToken);
    if (firebaseData) {
      return firebaseData;
    }
  } catch (err: any) {
    if (err.message && (err.message.includes("expired") || err.message.includes("signature"))) {
      throw err;
    }
  }

  // 2. Cryptographic Google OAuth2 ID Token verification (Native Android/iOS & Web Google Sign-In)
  const validAudiences = Array.from(
    new Set(
      [
        process.env.GOOGLE_CLIENT_ID,
        "711929477090-s0631ngvj6369040a1ddsgq6mkosklnj.apps.googleusercontent.com",
      ].filter(Boolean) as string[]
    )
  );

  if (validAudiences.length > 0) {
    try {
      const ticket = await googleClient.verifyIdToken({
        idToken,
        audience: validAudiences,
      });
      const payload = ticket.getPayload();
      if (payload && payload.email) {
        return {
          googleId: payload.sub,
          email: payload.email,
          name: payload.name || "Auravibe Listener",
          picture: payload.picture || "",
          provider: "google",
        };
      }
    } catch (googleErr) {
      console.warn("Direct Google OAuth verification failed:", googleErr);
    }
  }

  // 3. Fallback: Only allow unverified token payload in local development if explicitly enabled
  if (process.env.NODE_ENV !== "production" && process.env.ALLOW_DEV_TOKEN_FALLBACK === "true") {
    try {
      const parts = idToken.split(".");
      if (parts.length === 3) {
        const payload = JSON.parse(Buffer.from(parts[1], "base64").toString());
        if (payload.email) {
          return {
            googleId: payload.sub || `user_${Date.now()}`,
            email: payload.email,
            name: payload.name || "Auravibe Listener",
            picture: payload.picture || "",
            provider: "firebase",
          };
        }
      }
    } catch {}
  }

  throw new Error("Unable to verify authentication token");
}

export async function findOrCreateUserAndSession(googleData: AuthUserData) {
  let user = await db.query.users.findFirst({
    where: eq(users.email, googleData.email),
  });

  if (user) {
    // Update name/picture if updated
    await db
      .update(users)
      .set({
        name: googleData.name || user.name,
        picture: googleData.picture || user.picture,
        authProvider: googleData.provider || user.authProvider || "firebase",
        updatedAt: new Date(),
      })
      .where(eq(users.userId, user.userId));

    // Fetch refreshed user
    user = (await db.query.users.findFirst({
      where: eq(users.userId, user.userId),
    }))!;
  } else {
    const userId = googleData.googleId || `user_${uuidv4().replace(/-/g, "").substring(0, 12)}`;
    const [newUser] = await db
      .insert(users)
      .values({
        id: uuidv4(),
        userId,
        email: googleData.email,
        name: googleData.name,
        picture: googleData.picture,
        bio: "",
        authProvider: googleData.provider || "firebase",
      })
      .returning();

    user = newUser;

    // Create default settings for new user
    await db
      .insert(userSettings)
      .values({
        id: `set_${userId}`,
        userId,
        theme: "dark",
        autoplay: true,
        crossfade: false,
        audioQuality: "high",
        saveHistory: true,
        personalized: true,
        notifications: true,
        language: "en",
      })
      .onConflictDoNothing();
  }

  // Generate 7-day session token
  const sessionToken = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  await db.insert(userSessions).values({
    id: uuidv4(),
    userId: user.userId,
    sessionToken,
    expiresAt,
  });

  return {
    user,
    sessionToken,
    expiresAt,
  };
}
