import fs from "fs";
import path from "path";
import { Request, Response } from "express";

const UPLOADS_DIR = path.resolve(process.cwd(), "uploads");

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const SAFE_MIME_MAP: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
  ".webm": "audio/webm",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

export function getUploadsPath() {
  return UPLOADS_DIR;
}

export function streamLocalFile(
  filePath: string,
  req: Request,
  res: Response,
  fallbackMimeType = "application/octet-stream"
) {
  // Prevent Path Traversal & Directory Listing (OWASP A01)
  const sanitizedFilename = path.basename(String(filePath || ""));
  if (
    !sanitizedFilename ||
    sanitizedFilename.startsWith(".") ||
    sanitizedFilename.includes("..") ||
    sanitizedFilename.includes("\0")
  ) {
    return res.status(404).json({ detail: "File not found" });
  }

  const fullPath = path.resolve(UPLOADS_DIR, sanitizedFilename);
  if (!fullPath.startsWith(UPLOADS_DIR + path.sep)) {
    return res.status(403).json({ detail: "Access denied" });
  }

  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ detail: "File not found" });
  }

  const stat = fs.statSync(fullPath);
  if (!stat.isFile()) {
    return res.status(404).json({ detail: "File not found" });
  }

  const ext = path.extname(sanitizedFilename).toLowerCase();
  const mimeType = SAFE_MIME_MAP[ext] || fallbackMimeType;
  const fileSize = stat.size;
  const range = req.headers.range;

  // Prevent browser MIME-sniffing or executing uploaded files as scripts
  const securityHeaders = {
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "Content-Security-Policy": "default-src 'none'; media-src 'self'; img-src 'self'",
    "Cache-Control": "private, max-age=86400",
  };

  if (range) {
    const parts = range.replace(/bytes=/, "").split("-");
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;

    if (isNaN(start) || isNaN(end) || start < 0 || end < start || start >= fileSize || end >= fileSize) {
      res.status(416).send("Requested range not satisfiable");
      return;
    }

    const chunksize = end - start + 1;
    const file = fs.createReadStream(fullPath, { start, end });
    const head = {
      ...securityHeaders,
      "Content-Range": `bytes ${start}-${end}/${fileSize}`,
      "Accept-Ranges": "bytes",
      "Content-Length": String(chunksize),
      "Content-Type": mimeType,
    };

    res.status(206).set(head);
    file.pipe(res);
  } else {
    const head = {
      ...securityHeaders,
      "Content-Length": String(fileSize),
      "Content-Type": mimeType,
      "Accept-Ranges": "bytes",
    };
    res.status(200).set(head);
    fs.createReadStream(fullPath).pipe(res);
  }
}
