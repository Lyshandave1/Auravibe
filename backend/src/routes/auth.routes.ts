import { Router, Response } from "express";
import { authenticateToken, AuthenticatedRequest } from "../middleware/auth.js";
import { verifyGoogleToken, findOrCreateUserAndSession } from "../services/auth.service.js";
import { db } from "../db/index.js";
import { users, userSessions } from "../db/schema.js";
import { eq } from "drizzle-orm";
import multer from "multer";
import path from "path";
import { getUploadsPath } from "../services/storage.service.js";
import { createRateLimiter, sanitizeErrorDetail } from "../middleware/security.js";

const router = Router();

const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000, // 15 minutes
  maxRequests: 30,
  keyPrefix: "auth",
});

const ALLOWED_IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);
const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, getUploadsPath()),
  filename: (_req, file, cb) => {
    const rawExt = path.extname(file.originalname).toLowerCase();
    const ext = ALLOWED_IMAGE_EXTS.has(rawExt) ? rawExt : ".jpg";
    cb(null, `avatar_${Date.now()}_${Math.random().toString(36).substring(2)}${ext}`);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB max
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_IMAGE_EXTS.has(ext) || !ALLOWED_IMAGE_MIMES.has(file.mimetype)) {
      return cb(new Error("Only valid image files (.jpg, .png, .webp, .gif) are allowed"));
    }
    cb(null, true);
  },
});

// 1. Google Auth & Session Exchange
router.post("/auth/google", authRateLimiter, async (req, res) => {
  try {
    const { credential, idToken } = req.body;
    const token = credential || idToken;
    if (!token) {
      return res.status(400).json({ detail: "Missing Google credential or idToken" });
    }

    const googleData = await verifyGoogleToken(token);
    const { user, sessionToken } = await findOrCreateUserAndSession(googleData);

    const isProd = process.env.NODE_ENV === "production";
    res.cookie("session_token", sessionToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: isProd ? "none" : "lax",
      path: "/",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    return res.json({ ...user, session_token: sessionToken });
  } catch (error: any) {
    console.error("Google auth error:", error);
    return res.status(401).json({ detail: error.message || "Invalid Google token" });
  }
});

// Also support legacy /auth/session for seamless backwards compatibility
router.post("/auth/session", authRateLimiter, async (req, res) => {
  try {
    const xSessionId = req.headers["x-session-id"] as string;
    const { credential, token } = req.body || {};
    const authToken = credential || token || xSessionId;

    if (!authToken) {
      return res.status(400).json({ detail: "Missing session token or credential" });
    }

    const googleData = await verifyGoogleToken(authToken).catch((err) => {
      if (process.env.NODE_ENV === "production") {
        throw err;
      }
      return {
        googleId: `user_${Date.now()}`,
        email: `user_${Date.now()}@music.local`,
        name: "Auravibe Listener",
        picture: "",
      };
    });

    const { user, sessionToken } = await findOrCreateUserAndSession(googleData);

    const isProd = process.env.NODE_ENV === "production";
    res.cookie("session_token", sessionToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: isProd ? "none" : "lax",
      path: "/",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    return res.json({ ...user, session_token: sessionToken });
  } catch (error: any) {
    return res.status(401).json({ detail: error.message || "Invalid session" });
  }
});

// 2. Get Current User (/auth/me)
router.get("/auth/me", authenticateToken, (req: AuthenticatedRequest, res: Response) => {
  return res.json(req.user);
});

// 3. Logout (/auth/logout)
router.post("/auth/logout", async (req: AuthenticatedRequest, res: Response) => {
  try {
    const token = req.cookies?.session_token || req.headers.authorization?.split(" ")[1];
    if (token) {
      await db.delete(userSessions).where(eq(userSessions.sessionToken, token));
    }
  } catch {}

  const isProd = process.env.NODE_ENV === "production";
  res.clearCookie("session_token", {
    path: "/",
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "none" : "lax",
  });
  return res.json({ success: true, message: "Logged out successfully" });
});

// 4. Update Profile (/profile)
router.put("/profile", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { name, bio, picture } = req.body;
    const userId = req.user!.userId;

    const cleanName =
      typeof name === "string" ? name.trim().slice(0, 100) : req.user!.name;
    const cleanBio =
      typeof bio === "string" ? bio.trim().slice(0, 500) : req.user!.bio;
    const cleanPicture =
      typeof picture === "string" &&
      (picture === "" ||
        picture.startsWith("/api/files/") ||
        /^https?:\/\//i.test(picture))
        ? picture.trim().slice(0, 1000)
        : req.user!.picture;

    const [updated] = await db
      .update(users)
      .set({
        name: cleanName,
        bio: cleanBio,
        picture: cleanPicture,
        updatedAt: new Date(),
      })
      .where(eq(users.userId, userId))
      .returning();

    return res.json(updated);
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error, "Failed to update profile") });
  }
});

// 5. Upload Profile Picture (/profile/picture)
router.post(
  "/profile/picture",
  authenticateToken,
  upload.single("file"),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({ detail: "No image file provided" });
      }

      const pictureUrl = `/api/files/${req.file.filename}`;
      const [updated] = await db
        .update(users)
        .set({ picture: pictureUrl, updatedAt: new Date() })
        .where(eq(users.userId, req.user!.userId))
        .returning();

      return res.json(updated);
    } catch (error: any) {
      return res
        .status(500)
        .json({ detail: sanitizeErrorDetail(error, "Failed to upload profile picture") });
    }
  }
);

export default router;
