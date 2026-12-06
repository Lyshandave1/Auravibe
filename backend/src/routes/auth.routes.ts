import { Router, Response } from "express";
import { authenticateToken, AuthenticatedRequest } from "../middleware/auth.js";
import { verifyGoogleToken, findOrCreateUserAndSession } from "../services/auth.service.js";
import { db } from "../db/index.js";
import { users, userSessions } from "../db/schema.js";
import { eq } from "drizzle-orm";
import multer from "multer";
import path from "path";
import { getUploadsPath } from "../services/storage.service.js";

const router = Router();

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, getUploadsPath()),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || ".jpg";
    cb(null, `avatar_${Date.now()}_${Math.random().toString(36).substring(2)}${ext}`);
  },
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } }); // 5MB max

// 1. Google Auth & Session Exchange
router.post("/auth/google", async (req, res) => {
  try {
    const { credential, idToken } = req.body;
    const token = credential || idToken;
    if (!token) {
      return res.status(400).json({ detail: "Missing Google credential or idToken" });
    }

    const googleData = await verifyGoogleToken(token);
    const { user, sessionToken, expiresAt } = await findOrCreateUserAndSession(googleData);

    res.cookie("session_token", sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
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
router.post("/auth/session", async (req, res) => {
  try {
    const xSessionId = req.headers["x-session-id"] as string;
    const { credential, token } = req.body || {};
    const authToken = credential || token || xSessionId;

    if (!authToken) {
      return res.status(400).json({ detail: "Missing session token or credential" });
    }

    const googleData = await verifyGoogleToken(authToken).catch(() => ({
      googleId: `user_${Date.now()}`,
      email: `user_${Date.now()}@music.local`,
      name: "Auravibe Listener",
      picture: "",
    }));

    const { user, sessionToken } = await findOrCreateUserAndSession(googleData);

    res.cookie("session_token", sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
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

  res.clearCookie("session_token", { path: "/" });
  return res.json({ success: true, message: "Logged out successfully" });
});

// 4. Update Profile (/profile)
router.put("/profile", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { name, bio, picture } = req.body;
    const userId = req.user!.userId;

    const [updated] = await db
      .update(users)
      .set({
        name: name !== undefined ? name : req.user!.name,
        bio: bio !== undefined ? bio : req.user!.bio,
        picture: picture !== undefined ? picture : req.user!.picture,
        updatedAt: new Date(),
      })
      .where(eq(users.userId, userId))
      .returning();

    return res.json(updated);
  } catch (error: any) {
    return res.status(500).json({ detail: error.message });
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
      return res.status(500).json({ detail: error.message });
    }
  }
);

export default router;
