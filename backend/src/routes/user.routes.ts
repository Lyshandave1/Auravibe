import { Router, Response } from "express";
import { authenticateToken, AuthenticatedRequest } from "../middleware/auth.js";
import { db } from "../db/index.js";
import {
  favorites,
  playlists,
  playlistTracks,
  songs,
  listeningHistory,
  userSettings,
  userUploads,
  followedArtists,
} from "../db/schema.js";
import { eq, and, desc, asc, inArray, sql } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
import multer from "multer";
import path from "path";
import { getUploadsPath, streamLocalFile } from "../services/storage.service.js";
import { sanitizeErrorDetail } from "../middleware/security.js";
import { resolveManyArtistPortraits } from "../services/music.service.js";
import { resolveRequestRegion } from "./music.routes.js";

const router = Router();

// Upsert canonical song row and self-heal missing album, coverUrl, audioUrl, or 0/30s placeholder duration
async function upsertCanonicalSong(executor: typeof db | any, songData: any) {
  const newAlbum = String(songData.album || "").trim();
  const newCover = String(songData.coverUrl || "").trim();
  const newAudio = String(songData.audioUrl || "").trim();
  const newDur = Math.round(Number(songData.duration || 0));

  await executor
    .insert(songs)
    .values({
      id: String(songData.id),
      title: songData.title || "Untitled",
      artist: songData.artist || "Unknown Artist",
      album: newAlbum,
      coverUrl: newCover,
      audioUrl: newAudio,
      duration: newDur,
      genre: songData.genre || "",
      source: songData.source || "itunes",
      playbackMode: songData.playbackMode || "resolver",
    })
    .onConflictDoUpdate({
      target: songs.id,
      set: {
        album: sql`CASE WHEN ${songs.album} IS NULL OR ${songs.album} = '' THEN ${newAlbum} ELSE ${songs.album} END`,
        coverUrl: sql`CASE WHEN ${songs.coverUrl} IS NULL OR ${songs.coverUrl} = '' THEN ${newCover} ELSE ${songs.coverUrl} END`,
        audioUrl: sql`CASE WHEN ${songs.audioUrl} IS NULL OR ${songs.audioUrl} = '' THEN ${newAudio} ELSE ${songs.audioUrl} END`,
        duration: sql`CASE WHEN (${songs.duration} IS NULL OR ${songs.duration} <= 30) AND ${newDur} > 30 THEN ${newDur} ELSE ${songs.duration} END`,
      },
    });
}

const ALLOWED_AUDIO_EXTS = new Set([
  ".mp3",
  ".wav",
  ".ogg",
  ".m4a",
  ".aac",
  ".flac",
  ".webm",
]);

const ALLOWED_COVER_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, getUploadsPath()),
  filename: (_req, file, cb) => {
    const rawExt = path.extname(file.originalname).toLowerCase();
    const isCover = file.fieldname === "cover" || file.mimetype.startsWith("image/");
    if (isCover) {
      const ext = ALLOWED_COVER_EXTS.has(rawExt) ? rawExt : ".jpg";
      cb(null, `cover_${Date.now()}_${Math.random().toString(36).substring(2)}${ext}`);
      return;
    }
    const ext = ALLOWED_AUDIO_EXTS.has(rawExt) ? rawExt : ".mp3";
    cb(null, `audio_${Date.now()}_${Math.random().toString(36).substring(2)}${ext}`);
  },
});
const uploadAudio = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB max
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (file.fieldname === "cover") {
      const isImageMime = file.mimetype.startsWith("image/");
      if (!ALLOWED_COVER_EXTS.has(ext) || !isImageMime) {
        return cb(new Error("Only valid cover images (.jpg, .png, .webp, .gif) are allowed"));
      }
      cb(null, true);
      return;
    }
    const isAudioMime =
      file.mimetype.startsWith("audio/") ||
      file.mimetype === "video/mp4" ||
      file.mimetype === "application/octet-stream";
    if (!ALLOWED_AUDIO_EXTS.has(ext) || !isAudioMime) {
      return cb(new Error("Only valid audio files (.mp3, .wav, .ogg, .m4a, .aac, .flac) are allowed"));
    }
    cb(null, true);
  },
});

// ==================== 1. FAVORITES ====================
router.get("/favorites", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.userId;
    const favs = await db.query.favorites.findMany({
      where: eq(favorites.userId, userId),
      orderBy: [desc(favorites.addedAt)],
      with: { song: true },
    });
    return res.json(favs.map((f) => ({ ...f.song, added_at: f.addedAt })));
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
});

router.post(
  "/favorites/toggle",
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.user!.userId;
      const songData = req.body;
      if (!songData?.id) {
        return res.status(400).json({ detail: "Missing song data" });
      }

      // Ensure canonical song exists and self-heals missing metadata
      await upsertCanonicalSong(db, songData);

      const existing = await db.query.favorites.findFirst({
        where: and(eq(favorites.userId, userId), eq(favorites.songId, songData.id)),
      });

      if (existing) {
        await db
          .delete(favorites)
          .where(and(eq(favorites.userId, userId), eq(favorites.songId, songData.id)));
        return res.json({ favorited: false, is_favorite: false });
      } else {
        await db.insert(favorites).values({
          userId,
          songId: songData.id,
          addedAt: new Date(),
        });
        return res.json({ favorited: true, is_favorite: true });
      }
    } catch (error: any) {
      return res.status(500).json({ detail: sanitizeErrorDetail(error) });
    }
  }
);

router.post("/favorites", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.userId;
    const songData = req.body.song || req.body;
    if (!songData?.id) return res.status(400).json({ detail: "Missing song data" });

    await upsertCanonicalSong(db, songData);

    await db
      .insert(favorites)
      .values({
        userId,
        songId: songData.id,
        addedAt: new Date(),
      })
      .onConflictDoNothing();

    return res.json({ favorited: true });
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
});

router.delete(
  "/favorites/:id",
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.user!.userId;
      const id = String(req.params.id);
      await db.delete(favorites).where(and(eq(favorites.userId, userId), eq(favorites.songId, id)));
      return res.json({ favorited: false });
    } catch (error: any) {
      return res.status(500).json({ detail: sanitizeErrorDetail(error) });
    }
  }
);

// ==================== 1.1 FOLLOWED ARTISTS ====================
router.get("/artists/followed", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.userId;
    const list = await db.query.followedArtists.findMany({
      where: eq(followedArtists.userId, userId),
      orderBy: [desc(followedArtists.followedAt)],
    });

    const needsPortraitLookup = list
      .filter(
        (a) =>
          !a.coverUrl ||
          /toy\s*story|unsplash\.com|^data:/i.test(a.coverUrl) ||
          !a.coverUrl.includes("dzcdn.net/images/artist/")
      )
      .map((a) => a.artistName);

    const region = needsPortraitLookup.length > 0 ? await resolveRequestRegion(req) : undefined;
    const portraits =
      needsPortraitLookup.length > 0
        ? await resolveManyArtistPortraits(needsPortraitLookup, region).catch(
            () => ({} as Record<string, string>)
          )
        : {};

    return res.json(
      list.map((a) => {
        const officialImg =
          portraits[a.artistName] || portraits[a.artistName.toLowerCase()] || a.coverUrl || "";
        if (officialImg && officialImg !== a.coverUrl) {
          db.update(followedArtists)
            .set({ coverUrl: officialImg })
            .where(eq(followedArtists.id, a.id))
            .catch(() => {});
        }
        return {
          id: a.id,
          name: a.artistName,
          coverUrl: officialImg,
          followedAt: a.followedAt,
        };
      })
    );
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
});

router.post(
  "/artists/follow/toggle",
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.user!.userId;
      const { artistName, name, coverUrl } = req.body;
      const targetName = (artistName || name || "").trim();
      if (!targetName) {
        return res.status(400).json({ detail: "Missing artist name" });
      }

      const normalizeFollowKey = (s: string) =>
        (s || "").toLowerCase().trim().replace(/[-_.'’`\s]/g, "");
      const targetKey = normalizeFollowKey(targetName);

      const userFollows = await db.query.followedArtists.findMany({
        where: eq(followedArtists.userId, userId),
      });
      const existing = userFollows.find(
        (a) => normalizeFollowKey(a.artistName) === targetKey
      );

      if (existing) {
        await db
          .delete(followedArtists)
          .where(
            and(
              eq(followedArtists.userId, userId),
              eq(followedArtists.id, existing.id)
            )
          );
        return res.json({ following: false, artistName: targetName });
      } else {
        await db
          .insert(followedArtists)
          .values({
            id: uuidv4(),
            userId,
            artistName: targetName,
            coverUrl: coverUrl || "",
            followedAt: new Date(),
          })
          .onConflictDoNothing();
        return res.json({ following: true, artistName: targetName, coverUrl: coverUrl || "" });
      }
    } catch (error: any) {
      return res.status(500).json({ detail: sanitizeErrorDetail(error) });
    }
  }
);

// ==================== 2. PLAYLISTS ====================
router.get("/playlists", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userPlaylists = await db.query.playlists.findMany({
      where: eq(playlists.userId, req.user!.userId),
      orderBy: [desc(playlists.createdAt)],
      with: {
        tracks: {
          orderBy: [asc(playlistTracks.trackOrder)],
          with: { song: true },
        },
      },
    });

    const formatted = userPlaylists.map((p) => ({
      id: p.id,
      user_id: p.userId,
      name: p.name,
      description: p.description,
      cover_url: p.coverUrl,
      is_public: p.isPublic,
      created_at: p.createdAt,
      updated_at: p.updatedAt,
      songs: p.tracks.map((t) => t.song),
      song_count: p.tracks.length,
    }));

    return res.json(formatted);
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
});

router.post("/playlists", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { name, description } = req.body;
    if (!name?.trim()) return res.status(400).json({ detail: "Playlist name is required" });

    const newId = uuidv4();
    const [created] = await db
      .insert(playlists)
      .values({
        id: newId,
        userId: req.user!.userId,
        name: name.trim(),
        description: description || "",
        coverUrl: "",
      })
      .returning();

    return res.status(201).json({
      ...created,
      user_id: created.userId,
      songs: [],
      song_count: 0,
    });
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
});

const formatPlaylistWithTracks = (p: any) => ({
  id: p.id,
  user_id: p.userId,
  name: p.name,
  description: p.description,
  cover_url: p.coverUrl,
  is_public: p.isPublic,
  created_at: p.createdAt,
  updated_at: p.updatedAt,
  songs: (p.tracks || []).map((t: any) => t.song),
  song_count: (p.tracks || []).length,
  success: true,
});

const getFormattedPlaylist = async (pid: string) => {
  const p = await db.query.playlists.findFirst({
    where: eq(playlists.id, pid),
    with: {
      tracks: {
        orderBy: [asc(playlistTracks.trackOrder)],
        with: { song: true },
      },
    },
  });
  if (!p) return null;
  return formatPlaylistWithTracks(p);
};

router.get(
  "/playlists/:pid",
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const formatted = await getFormattedPlaylist(String(req.params.pid));
      if (!formatted) return res.status(404).json({ detail: "Playlist not found" });
      if (formatted.user_id !== req.user!.userId && !formatted.is_public) {
        return res.status(403).json({ detail: "Not authorized to view this playlist" });
      }
      return res.json(formatted);
    } catch (error: any) {
      return res.status(500).json({ detail: sanitizeErrorDetail(error) });
    }
  }
);

router.put(
  "/playlists/:pid",
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { name, description } = req.body;
      const [updated] = await db
        .update(playlists)
        .set({
          name: name || undefined,
          description: description !== undefined ? description : undefined,
          updatedAt: new Date(),
        })
        .where(
          and(eq(playlists.id, String(req.params.pid)), eq(playlists.userId, req.user!.userId))
        )
        .returning();

      if (!updated) return res.status(404).json({ detail: "Playlist not found or unauthorized" });
      const formatted = await getFormattedPlaylist(String(req.params.pid));
      return res.json(formatted || updated);
    } catch (error: any) {
      return res.status(500).json({ detail: sanitizeErrorDetail(error) });
    }
  }
);

router.delete(
  "/playlists/:pid",
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const [deleted] = await db
        .delete(playlists)
        .where(
          and(eq(playlists.id, String(req.params.pid)), eq(playlists.userId, req.user!.userId))
        )
        .returning();

      if (!deleted) return res.status(404).json({ detail: "Playlist not found or unauthorized" });
      return res.json({ success: true, message: "Playlist deleted" });
    } catch (error: any) {
      return res.status(500).json({ detail: sanitizeErrorDetail(error) });
    }
  }
);

// Add song to playlist (support both /songs and /tracks)
const addSongToPlaylist = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const pid = String(req.params.pid);
    const songData = req.body;
    if (!songData?.id) return res.status(400).json({ detail: "Song data is required" });

    // OWASP A01: Verify playlist ownership before modifying
    const targetPlaylist = await db.query.playlists.findFirst({
      where: and(eq(playlists.id, pid), eq(playlists.userId, req.user!.userId)),
    });
    if (!targetPlaylist) {
      return res.status(404).json({ detail: "Playlist not found or unauthorized" });
    }

    await db.transaction(async (tx) => {
      // 1. Ensure canonical song and self-heal missing metadata
      await upsertCanonicalSong(tx, songData);

      // 2. Count existing tracks for next order
      const currentTracks = await tx.query.playlistTracks.findMany({
        where: eq(playlistTracks.playlistId, pid),
      });

      // 3. Add to junction
      await tx
        .insert(playlistTracks)
        .values({
          id: `pt_${pid}_${songData.id}_${Date.now()}`,
          playlistId: pid,
          songId: songData.id,
          trackOrder: currentTracks.length,
        })
        .onConflictDoNothing();

      // 4. Update playlist coverUrl if currently empty and song has coverUrl
      if (songData.coverUrl && currentTracks.length === 0) {
        await tx
          .update(playlists)
          .set({ coverUrl: songData.coverUrl, updatedAt: new Date() })
          .where(and(eq(playlists.id, pid), eq(playlists.userId, req.user!.userId)));
      }
    });

    const updated = await getFormattedPlaylist(pid);
    return res.json(updated || { success: true });
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
};
router.post("/playlists/:pid/songs", authenticateToken, addSongToPlaylist);
router.post("/playlists/:pid/tracks", authenticateToken, addSongToPlaylist);

// Remove song from playlist (support both /songs/:song_id and /tracks/:song_id)
const removeSongFromPlaylist = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const pid = String(req.params.pid);
    const song_id = String(req.params.song_id);

    // OWASP A01: Verify playlist ownership before deleting track
    const targetPlaylist = await db.query.playlists.findFirst({
      where: and(eq(playlists.id, pid), eq(playlists.userId, req.user!.userId)),
    });
    if (!targetPlaylist) {
      return res.status(404).json({ detail: "Playlist not found or unauthorized" });
    }

    await db
      .delete(playlistTracks)
      .where(and(eq(playlistTracks.playlistId, pid), eq(playlistTracks.songId, song_id)));

    // Sync playlist coverUrl to remaining first track (or clear if now empty)
    const remaining = await db.query.playlistTracks.findMany({
      where: eq(playlistTracks.playlistId, pid),
      orderBy: [asc(playlistTracks.trackOrder)],
      with: { song: true },
      limit: 1,
    });
    const nextCover = remaining[0]?.song?.coverUrl || "";
    await db
      .update(playlists)
      .set({ coverUrl: nextCover, updatedAt: new Date() })
      .where(and(eq(playlists.id, pid), eq(playlists.userId, req.user!.userId)));

    const updated = await getFormattedPlaylist(pid);
    return res.json(updated || { success: true });
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
};
router.delete("/playlists/:pid/songs/:song_id", authenticateToken, removeSongFromPlaylist);
router.delete("/playlists/:pid/tracks/:song_id", authenticateToken, removeSongFromPlaylist);

// Reorder playlist tracks
router.put(
  "/playlists/:pid/reorder",
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const pid = String(req.params.pid);
      const { order } = req.body; // array of song_ids in order
      if (!Array.isArray(order)) return res.status(400).json({ detail: "Order array required" });

      // OWASP A01: Verify playlist ownership before reordering
      const targetPlaylist = await db.query.playlists.findFirst({
        where: and(eq(playlists.id, pid), eq(playlists.userId, req.user!.userId)),
      });
      if (!targetPlaylist) {
        return res.status(404).json({ detail: "Playlist not found or unauthorized" });
      }

      await db.transaction(async (tx) => {
        for (let i = 0; i < order.length; i++) {
          await tx
            .update(playlistTracks)
            .set({ trackOrder: i })
            .where(and(eq(playlistTracks.playlistId, pid), eq(playlistTracks.songId, order[i])));
        }
      });

      const updated = await getFormattedPlaylist(pid);
      return res.json(updated || { success: true });
    } catch (error: any) {
      return res.status(500).json({ detail: sanitizeErrorDetail(error) });
    }
  }
);

// ==================== 3. LISTENING HISTORY & STATS ====================
router.get("/history", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const entries = await db.query.listeningHistory.findMany({
      where: eq(listeningHistory.userId, req.user!.userId),
      orderBy: [desc(listeningHistory.playedAt)],
      limit: 200,
      with: { song: true },
    });
    return res.json(
      entries.map((e) => ({
        id: e.id,
        user_id: e.userId,
        played_at: e.playedAt,
        song: e.song,
      }))
    );
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
});

router.post("/history", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const songData = req.body?.song || req.body;
    if (!songData?.id) return res.status(400).json({ detail: "Song required" });

    await upsertCanonicalSong(db, songData);

    const [entry] = await db
      .insert(listeningHistory)
      .values({
        id: uuidv4(),
        userId: req.user!.userId,
        songId: songData.id,
        playedAt: new Date(),
      })
      .returning();

    invalidateUserStatsCache(req.user!.userId);
    return res.status(201).json(entry);
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
});

router.delete(
  "/history/:entry_id",
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      await db
        .delete(listeningHistory)
        .where(
          and(
            eq(listeningHistory.id, String(req.params.entry_id)),
            eq(listeningHistory.userId, req.user!.userId)
          )
        );
      invalidateUserStatsCache(req.user!.userId);
      return res.json({ success: true });
    } catch (error: any) {
      return res.status(500).json({ detail: sanitizeErrorDetail(error) });
    }
  }
);

router.delete("/history", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    await db.delete(listeningHistory).where(eq(listeningHistory.userId, req.user!.userId));
    invalidateUserStatsCache(req.user!.userId);
    return res.json({ success: true, message: "History cleared" });
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
});

interface UserStatsCacheEntry {
  data: any;
  expiresAt: number;
}
const userStatsCache = new Map<string, UserStatsCacheEntry>();

export function invalidateUserStatsCache(userId: string) {
  userStatsCache.delete(userId);
}

router.get("/stats", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.userId;
    const now = Date.now();
    const cached = userStatsCache.get(userId);
    if (cached && cached.expiresAt > now) {
      return res.json(cached.data);
    }

    const historyEntries = await db.query.listeningHistory.findMany({
      where: eq(listeningHistory.userId, userId),
      with: { song: true },
    });

    const artistCounts: Record<string, number> = {};
    const trackCounts: Record<string, { count: number; song: any }> = {};

    for (const h of historyEntries) {
      if (!h.song) continue;
      artistCounts[h.song.artist] = (artistCounts[h.song.artist] || 0) + 1;
      if (!trackCounts[h.song.id]) {
        trackCounts[h.song.id] = { count: 0, song: h.song };
      }
      trackCounts[h.song.id].count += 1;
    }

    const topArtists = Object.entries(artistCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([artist, plays]) => ({ artist, name: artist, plays, count: plays }));

    const topSongs = Object.values(trackCounts)
      .sort((a, b) => b.count - a.count)
      .slice(0, 10)
      .map((item) => ({ ...item.song, plays: item.count }));

    const result = {
      total_plays: historyEntries.length,
      top_artists: topArtists,
      top_songs: topSongs,
    };

    userStatsCache.set(userId, { data: result, expiresAt: now + 30 * 1000 });
    return res.json(result);
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
});

// ==================== 4. SETTINGS ====================
router.get("/settings", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const settings = await db.query.userSettings.findFirst({
      where: eq(userSettings.userId, req.user!.userId),
    });
    return res.json(
      settings || {
        theme: "dark",
        autoplay: true,
        crossfade: false,
        audioQuality: "high",
        saveHistory: true,
        personalized: true,
        notifications: true,
        language: "en",
      }
    );
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
});

router.put("/settings", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rawUpdates = req.body || {};
    const updates: Record<string, any> = {};
    if (rawUpdates.theme !== undefined) updates.theme = String(rawUpdates.theme);
    if (rawUpdates.audioQuality !== undefined)
      updates.audioQuality = String(rawUpdates.audioQuality);
    if (rawUpdates.language !== undefined) updates.language = String(rawUpdates.language);
    if (rawUpdates.autoplay !== undefined) updates.autoplay = Boolean(rawUpdates.autoplay);
    if (rawUpdates.crossfade !== undefined) updates.crossfade = Boolean(rawUpdates.crossfade);
    if (rawUpdates.saveHistory !== undefined) updates.saveHistory = Boolean(rawUpdates.saveHistory);
    if (rawUpdates.personalized !== undefined)
      updates.personalized = Boolean(rawUpdates.personalized);
    if (rawUpdates.notifications !== undefined)
      updates.notifications = Boolean(rawUpdates.notifications);

    const userId = req.user!.userId;

    const [updated] = await db
      .insert(userSettings)
      .values({
        id: `set_${userId}`,
        userId,
        ...updates,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: userSettings.userId,
        set: { ...updates, updatedAt: new Date() },
      })
      .returning();

    return res.json(updated);
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
});

// ==================== 5. USER UPLOADS & AUDIO STREAMING ====================
const uploadMiddleware = (req: any, res: any, next: any) => {
  uploadAudio.any()(req, res, (err) => {
    if (err) return next(err);
    const files = Array.isArray(req.files) ? req.files : [];
    if (!req.file && files.length > 0) {
      req.file =
        files.find(
          (f: any) =>
            f.fieldname === "audio" ||
            f.fieldname === "file" ||
            (f.mimetype && f.mimetype.startsWith("audio/"))
        ) || files.find((f: any) => f.fieldname !== "cover");
    }
    req.coverFile = files.find(
      (f: any) => f.fieldname === "cover" || (f.mimetype && f.mimetype.startsWith("image/"))
    );
    next();
  });
};

// ==================== 5. UPLOADS ====================
router.post(
  "/upload",
  authenticateToken,
  uploadMiddleware,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const coverFile = (req as any).coverFile;
      if (!req.file) return res.status(400).json({ detail: "Audio file is required" });

      // Enforce upload limit for Free tier (max 3 custom tracks)
      const isPro = req.user?.isPro || req.user?.plan === "premium";
      if (!isPro) {
        const existingUploads = await db.query.userUploads.findMany({
          where: and(eq(userUploads.userId, req.user!.userId), eq(userUploads.isDeleted, false)),
        });
        if (existingUploads.length >= 3) {
          try {
            const fs = await import("fs");
            if (req.file.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
            if (coverFile?.path && fs.existsSync(coverFile.path)) fs.unlinkSync(coverFile.path);
          } catch {}
          return res.status(403).json({
            detail: "Free plan is limited to 3 custom uploads. Upgrade to AuraVibe PRO for unlimited cloud storage and uploads!",
            code: "UPGRADE_REQUIRED",
          });
        }
      }

      const title = (req.body.title || req.file.originalname.replace(/\.[^/.]+$/, "")).trim();
      const artist = (req.body.artist || req.user!.name || "My Uploads").trim();
      const album = (req.body.album || "").trim();
      const genre = (req.body.genre || "").trim();
      const lyrics = (req.body.lyrics || "").trim();
      const parsedDuration = Math.max(0, parseInt(String(req.body.duration || "0"), 10) || 0);
      const coverUrl = coverFile?.filename ? `/api/files/${coverFile.filename}` : "";
      const songId = `upload_${Date.now()}_${Math.random().toString(36).substring(2)}`;
      const streamUrl = `/api/files/${req.file.filename}`;

      // 1. Insert into canonical songs catalog
      await db.insert(songs).values({
        id: songId,
        title,
        artist,
        album,
        coverUrl,
        audioUrl: streamUrl,
        duration: parsedDuration,
        genre,
        lyrics,
        source: "upload",
        playbackMode: "direct",
        availability: "direct",
      });

      // 2. Insert into user_uploads
      await db
        .insert(userUploads)
        .values({
          id: songId,
          userId: req.user!.userId,
          filename: req.file.filename,
          title,
          artist,
          album,
          duration: parsedDuration,
          mimeType: req.file.mimetype || "audio/mpeg",
          storagePath: req.file.path,
        })
        .returning();

      return res.status(201).json({
        id: songId,
        title,
        artist,
        album,
        genre,
        lyrics,
        coverUrl,
        audioUrl: streamUrl,
        duration: parsedDuration,
        source: "upload",
        playbackMode: "direct",
      });
    } catch (error: any) {
      return res.status(500).json({ detail: sanitizeErrorDetail(error) });
    }
  }
);

router.get("/uploads", authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const list = await db.query.userUploads.findMany({
      where: and(eq(userUploads.userId, req.user!.userId), eq(userUploads.isDeleted, false)),
      orderBy: [desc(userUploads.createdAt)],
    });

    const songIds = list.map((u) => u.id);
    const songMetaMap = new Map<string, { coverUrl: string; album: string; genre: string; lyrics: string }>();
    if (songIds.length > 0) {
      const linkedSongs = await db.query.songs.findMany({
        where: inArray(songs.id, songIds),
      });
      for (const s of linkedSongs) {
        songMetaMap.set(s.id, {
          coverUrl: s.coverUrl || "",
          album: s.album || "",
          genre: s.genre || "",
          lyrics: s.lyrics || "",
        });
      }
    }

    const formatted = list.map((u) => {
      const meta = songMetaMap.get(u.id);
      return {
        id: u.id,
        title: u.title,
        artist: u.artist,
        album: meta?.album || u.album || "",
        genre: meta?.genre || "",
        lyrics: meta?.lyrics || "",
        audioUrl: `/api/files/${u.filename}`,
        coverUrl: meta?.coverUrl || "",
        source: "upload",
        playbackMode: "direct",
        duration: u.duration,
        createdAt: u.createdAt,
      };
    });

    return res.json(formatted);
  } catch (error: any) {
    return res.status(500).json({ detail: sanitizeErrorDetail(error) });
  }
});

router.delete(
  "/uploads/:song_id",
  authenticateToken,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      await db
        .update(userUploads)
        .set({ isDeleted: true })
        .where(
          and(
            eq(userUploads.id, String(req.params.song_id)),
            eq(userUploads.userId, req.user!.userId)
          )
        );
      return res.json({ success: true, message: "Upload removed" });
    } catch (error: any) {
      return res.status(500).json({ detail: sanitizeErrorDetail(error) });
    }
  }
);

// Stream uploaded audio/avatar files with HTTP range request support
router.get("/files/:path", (req, res) => {
  streamLocalFile(req.params.path, req, res);
});

export default router;
