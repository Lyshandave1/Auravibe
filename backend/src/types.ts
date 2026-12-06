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
  releaseDate: z.string().optional(),
  _ytIds: z.array(z.string()).optional(),
});

export type Song = z.infer<typeof SongSchema>;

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
