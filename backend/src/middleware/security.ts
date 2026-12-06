import { Request, Response, NextFunction } from "express";
import zlib from "zlib";

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const rateLimitStore = new Map<string, RateLimitEntry>();

// Periodically clean up expired rate-limit entries to prevent memory growth
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of rateLimitStore.entries()) {
    if (entry.resetAt <= now) {
      rateLimitStore.delete(key);
    }
  }
}, 60 * 1000).unref();

function getClientIp(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.length > 0) {
    return forwarded.split(",")[0].trim();
  }
  return req.socket.remoteAddress || "unknown";
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
}) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = getClientIp(req);
    const key = `${options.keyPrefix}:${ip}`;
    const now = Date.now();

    let entry = rateLimitStore.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 1, resetAt: now + options.windowMs };
      rateLimitStore.set(key, entry);
    } else {
      entry.count += 1;
    }

    const remaining = Math.max(0, options.maxRequests - entry.count);
    res.setHeader("X-RateLimit-Limit", String(options.maxRequests));
    res.setHeader("X-RateLimit-Remaining", String(remaining));
    res.setHeader("X-RateLimit-Reset", String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > options.maxRequests) {
      return res.status(429).json({
        detail: "Too many requests. Please try again later.",
      });
    }

    next();
  };
}

/**
 * OWASP Security Headers & Browser File/Folder Exposure Protection
 */
export function securityHeadersAndFileGuard(req: Request, res: Response, next: NextFunction) {
  // 1. OWASP HTTP Security Headers
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("X-XSS-Protection", "0");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  res.setHeader("X-Download-Options", "noopen");
  res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=(self)"
  );

  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
  }

  // 2. Block browser access to dotfiles (.env, .git), source maps (.map), or internal config files
  const decodedPath = (() => {
    try {
      return decodeURIComponent(req.path);
    } catch {
      return req.path;
    }
  })();

  if (
    decodedPath.includes("..") ||
    decodedPath.includes("\0") ||
    /\/\.(?!well-known)/i.test(decodedPath) ||
    /\.(map|env|sql|bak|log|sh|ts|tsx)$/i.test(decodedPath) ||
    /^\/(src|node_modules|drizzle|dist|uploads)\b/i.test(decodedPath)
  ) {
    return res.status(404).json({ detail: "Not found" });
  }

  next();
}

const LOCAL_AND_LAN_ORIGIN_REGEX =
  /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d+)?$/;
const AURAVIBE_VERCEL_ORIGIN_REGEX = /^https:\/\/auravibe(?:-[a-z0-9-]+)?\.vercel\.app$/i;
const AURAVIBE_RAILWAY_ORIGIN_REGEX = /^https:\/\/auravibe(?:-[a-z0-9-]+)?\.up\.railway\.app$/i;

/**
 * Strict CORS origin validator — allows Auravibe production domains, explicit ALLOWED_ORIGINS,
 * and localhost/LAN dev origins while rejecting unrelated third-party origins in production.
 */
export function isAllowedCorsOrigin(
  origin: string | undefined,
  allowedOrigins: string[],
  isProduction = process.env.NODE_ENV === "production"
): boolean {
  if (!origin) return true;
  if (allowedOrigins.includes(origin)) return true;
  if (LOCAL_AND_LAN_ORIGIN_REGEX.test(origin)) return true;
  if (AURAVIBE_VERCEL_ORIGIN_REGEX.test(origin)) return true;
  if (AURAVIBE_RAILWAY_ORIGIN_REGEX.test(origin)) return true;
  if (!isProduction) return true;
  return false;
}

/**
 * Sanitize 500 error messages in production to prevent internal stack/SQL leakage (OWASP A05).
 */
export function sanitizeErrorDetail(error: unknown, fallback = "Internal server error"): string {
  if (process.env.NODE_ENV === "production") {
    return fallback;
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

/**
 * Lightweight zero-dependency Gzip compression for JSON API payloads >= 1 KB.
 * Leaves binary audio/file streams completely untouched.
 */
export function jsonCompressionMiddleware(req: Request, res: Response, next: NextFunction) {
  const acceptEncoding = String(req.headers["accept-encoding"] || "");
  if (!/\bgzip\b/i.test(acceptEncoding)) {
    return next();
  }

  const originalJson = res.json.bind(res);
  res.json = ((body: any) => {
    if (res.headersSent) {
      return originalJson(body);
    }
    try {
      const jsonStr = JSON.stringify(body);
      if (!jsonStr || jsonStr.length < 1024) {
        return originalJson(body);
      }
      const compressed = zlib.gzipSync(Buffer.from(jsonStr, "utf8"), { level: 6 });
      res.vary("Accept-Encoding");
      res.setHeader("Content-Encoding", "gzip");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Content-Length", String(compressed.length));
      return res.end(compressed);
    } catch {
      return originalJson(body);
    }
  }) as typeof res.json;

  next();
}

