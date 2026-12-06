import { Request, Response, NextFunction } from "express";
import { db } from "../db/index.js";
import { userSessions, users } from "../db/schema.js";
import { eq, and, gt } from "drizzle-orm";

export interface AuthenticatedUser {
  id: string;
  userId: string;
  email: string;
  name: string | null;
  picture: string | null;
  bio: string | null;
  plan?: string;
  isPro?: boolean;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export async function authenticateToken(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  try {
    let token = req.cookies?.session_token;
    const authHeader = req.headers.authorization;
    if (!token && authHeader && authHeader.startsWith("Bearer ")) {
      token = authHeader.split(" ")[1];
    }

    if (!token) {
      return res.status(401).json({ detail: "Not authenticated" });
    }

    // Special test token bypass for local pytest / developer testing (disabled in production)
    if (token === "testtoken_demo_123456" && process.env.NODE_ENV !== "production") {
      let testUser = await db.query.users.findFirst({
        where: eq(users.userId, "user_testdemo001"),
      });
      if (!testUser) {
        const [created] = await db
          .insert(users)
          .values({
            id: "u_user_testdemo001",
            userId: "user_testdemo001",
            email: "testdemo@music.local",
            name: "Demo Tester",
            picture: "",
            bio: "",
          })
          .returning();
        testUser = created;
      }
      req.user = {
        ...testUser,
        plan: testUser.plan || "free",
        isPro: testUser.plan === "premium",
      };
      return next();
    }

    // Query active session in PostgreSQL
    const session = await db.query.userSessions.findFirst({
      where: and(eq(userSessions.sessionToken, token), gt(userSessions.expiresAt, new Date())),
    });

    if (!session) {
      return res.status(401).json({ detail: "Invalid or expired session" });
    }

    const user = await db.query.users.findFirst({
      where: eq(users.userId, session.userId),
    });

    if (!user) {
      return res.status(401).json({ detail: "User not found" });
    }

    req.user = {
      ...user,
      plan: user.plan || "free",
      isPro: user.plan === "premium",
    };
    next();
  } catch (error) {
    console.error("Auth middleware error:", error);
    return res.status(500).json({ detail: "Authentication error" });
  }
}

export async function optionalAuth(req: AuthenticatedRequest, _res: Response, next: NextFunction) {
  try {
    let token = req.cookies?.session_token;
    const authHeader = req.headers.authorization;
    if (!token && authHeader && authHeader.startsWith("Bearer ")) {
      token = authHeader.split(" ")[1];
    }

    if (!token) {
      req.user = undefined;
      return next();
    }

    if (token === "testtoken_demo_123456" && process.env.NODE_ENV !== "production") {
      const testUser = await db.query.users.findFirst({
        where: eq(users.userId, "user_testdemo001"),
      });
      if (testUser) {
        req.user = {
          ...testUser,
          plan: testUser.plan || "free",
          isPro: testUser.plan === "premium",
        };
      }
      return next();
    }

    const session = await db.query.userSessions.findFirst({
      where: and(eq(userSessions.sessionToken, token), gt(userSessions.expiresAt, new Date())),
    });

    if (session) {
      const user = await db.query.users.findFirst({
        where: eq(users.userId, session.userId),
      });
      if (user) {
        req.user = {
          ...user,
          plan: user.plan || "free",
          isPro: user.plan === "premium",
        };
      }
    }
  } catch {
    req.user = undefined;
  }
  next();
}
