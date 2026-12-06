import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import * as dotenv from "dotenv";
import authRoutes from "./routes/auth.routes.js";
import musicRoutes from "./routes/music.routes.js";
import userRoutes from "./routes/user.routes.js";
import lyricsRoutes from "./routes/lyrics.routes.js";
import subscriptionRoutes from "./routes/subscription.routes.js";
import feedbackRoutes from "./routes/feedback.routes.js";
import { seedInitialData } from "./db/seed.js";
import { startBackgroundCatalogPrewarm } from "./services/music.service.js";
import {
  securityHeadersAndFileGuard,
  createRateLimiter,
} from "./middleware/security.js";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// Hide server fingerprinting header (OWASP A05)
app.disable("x-powered-by");
app.set("trust proxy", 1);

// Apply OWASP Security Headers & Browser File/Folder Exposure Guard
app.use(securityHeadersAndFileGuard);

// Global API Rate Limiter (1200 requests per minute per IP — supports HTTP 206 Range audio streaming & pre-warming)
const apiRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  maxRequests: 1200,
  keyPrefix: "api",
});
app.use("/api", apiRateLimiter);

// CORS configuration supporting allowed origins or local development
const allowedOrigins = (process.env.ALLOWED_ORIGINS || process.env.CLIENT_URL || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (
        !origin ||
        allowedOrigins.length === 0 ||
        allowedOrigins.includes(origin) ||
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ||
        /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin) ||
        /^https:\/\/[a-z0-9-]+\.up\.railway\.app$/i.test(origin)
      ) {
        return callback(null, true);
      }
      if (process.env.NODE_ENV !== "production") {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Session-Id",
      "Stripe-Signature",
      "Range",
      "X-Client-Timezone",
    ],
    exposedHeaders: ["Content-Length", "Content-Range", "Accept-Ranges"],
  })
);

app.use(cookieParser());
app.use(
  express.json({
    limit: "5mb",
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    },
  })
);
app.use(express.urlencoded({ extended: true, limit: "5mb" }));

// Redirect root to frontend web app
app.get("/", (_req, res) => {
  res.redirect(process.env.CLIENT_URL || "http://localhost:3000");
});

// Health Check (sanitized without exposing internal stack details in production)
app.get(["/api", "/api/health"], (_req, res) => {
  res.json({
    name: "Auravibe API",
    status: "healthy",
    timestamp: new Date().toISOString(),
  });
});

// Mount Routes
app.use("/api", authRoutes);
app.use("/api", musicRoutes);
app.use("/api", userRoutes);
app.use("/api", lyricsRoutes);
app.use("/api", subscriptionRoutes);
app.use("/api", feedbackRoutes);

// Catch-all 404 Handler (prevents directory/file probing)
app.use((_req, res) => {
  res.status(404).json({ detail: "Not found" });
});

// Global Error Handler (sanitizes 500 error details in production - OWASP A05)
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("Unhandled API error:", err.message || err);
  const status = err.status || 500;
  const isProd = process.env.NODE_ENV === "production";
  res.status(status).json({
    detail: status >= 500 && isProd ? "Internal server error" : err.message || "Request failed",
  });
});

async function startServer() {
  try {
    // Seed initial system data if needed
    await seedInitialData().catch((err) => console.warn("Seed warning:", err.message));

    app.listen(PORT, () => {
      console.log(`🎵 Auravibe Backend running on port ${PORT}`);
      console.log(`📡 API Base: http://localhost:${PORT}/api`);
      startBackgroundCatalogPrewarm();
    });
  } catch (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }
}

startServer();
