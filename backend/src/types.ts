import { z } from "zod";

// ==================== SONG SCHEMA ====================
export const SongSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  artist: z.string().min(1),
  album: z.string().default(""),
  coverUrl: z.string().default(""),
  audioUrl: z.string().default(""),
  duration: z.number().int().default(0),
  genre: z.string().default(""),
  source: z.string().default("itunes"), // itunes | youtube | upload | audius | jamendo | navidrome
  providerId: z.string().default(""),
  playbackMode: z.string().default("resolver"), // direct | resolver
  availability: z.string().default("fallback"),
  license: z.string().optional().default(""),
  sourceUrl: z.string().optional().default(""),
  lyrics: z.string().optional().default(""),
  _ytIds: z.array(z.string()).optional(),
});

export type Song = z.infer<typeof SongSchema>;

// ==================== PLAYLIST SCHEMAS ====================
export const PlaylistCreateSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional().default(""),
});
export type PlaylistCreateDto = z.infer<typeof PlaylistCreateSchema>;

export const PlaylistUpdateSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  description: z.string().max(500).optional(),
});
export type PlaylistUpdateDto = z.infer<typeof PlaylistUpdateSchema>;

export const ReorderSchema = z.object({
  order: z.array(z.string()),
});
export type ReorderDto = z.infer<typeof ReorderSchema>;

// ==================== USER & SETTINGS SCHEMAS ====================
export const ProfileUpdateSchema = z.object({
  name: z.string().optional(),
  bio: z.string().optional(),
  picture: z.string().optional(),
});
export type ProfileUpdateDto = z.infer<typeof ProfileUpdateSchema>;

export const SettingsUpdateSchema = z.object({
  theme: z.string().optional(),
  autoplay: z.boolean().optional(),
  crossfade: z.boolean().optional(),
  audioQuality: z.string().optional(),
  saveHistory: z.boolean().optional(),
  personalized: z.boolean().optional(),
  notifications: z.boolean().optional(),
  language: z.string().optional(),
});
export type SettingsUpdateDto = z.infer<typeof SettingsUpdateSchema>;

// ==================== LYRICS RESPONSE ====================
export interface SyncedLyricWord {
  time: number;
  endTime?: number;
  text: string;
}

export interface SyncedLyricLine {
  time: number;
  endTime?: number;
  text: string;
  words?: SyncedLyricWord[];
}

export interface LyricsResponse {
  found: boolean;
  synced: SyncedLyricLine[];
  plain: string;
  lrcDuration?: number;
  source?: string;
  cached?: boolean;
}
