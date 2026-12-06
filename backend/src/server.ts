import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import * as dotenv from "dotenv";
import authRoutes from "./routes/auth.routes.js";
import musicRoutes from "./routes/music.routes.js";
import userRoutes from "./routes/user.routes.js";
import lyricsRoutes from "./routes/lyrics.routes.js";
import subscriptionRoutes from "./routes/subscription.routes.js";
import { seedInitialData } from "./db/seed.js";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// CORS configuration supporting credentials from frontend on port 3000 / LAN
app.use(
  cors({
    origin: true,
    credentials: true,
  })
);

app.use(cookieParser());
app.use(
  express.json({
    limit: "25mb",
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    },
  })
);
app.use(express.urlencoded({ extended: true, limit: "25mb" }));

// Redirect root to frontend web app
app.get("/", (req, res) => {
  res.redirect("http://localhost:3000");
});

// Health Check
app.get(["/api", "/api/health"], (req, res) => {
  res.json({
    name: "Auravibe API",
    status: "healthy",
    engine: "Node.js + Express + TypeScript + Drizzle ORM + PostgreSQL",
    frontend_url: "http://localhost:3000",
    timestamp: new Date().toISOString(),
  });
});

// Mount Routes
app.use("/api", authRoutes);
app.use("/api", musicRoutes);
app.use("/api", userRoutes);
app.use("/api", lyricsRoutes);
app.use("/api", subscriptionRoutes);

// Global Error Handler
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error("Unhandled API error:", err);
  res.status(err.status || 500).json({
    detail: err.message || "Internal server error",
  });
});

async function startServer() {
  try {
    // Seed initial system data if needed
    await seedInitialData().catch((err) => console.warn("Seed warning:", err.message));

    app.listen(PORT, () => {
      console.log(`🎵 Auravibe Backend running on port ${PORT}`);
      console.log(`📡 API Base: http://localhost:${PORT}/api`);
    });
  } catch (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }
}

startServer();
