export interface Song {
  id: string;
  title: string;
  artist: string;
  album: string;
  coverUrl: string;
  audioUrl: string;
  duration: number;
  genre: string;
  source: string; // itunes | youtube | upload | audius | jamendo | navidrome
  providerId: string;
  playbackMode: string; // direct | resolver
  availability: string;
  license?: string;
  sourceUrl?: string;
  lyrics?: string;
  releaseDate?: string;
  _ytIds?: string[];
  added_at?: string;
  addedAt?: string;
}

export interface Playlist {
  id: string;
  user_id?: string;
  userId?: string;
  name: string;
  description: string;
  cover_url?: string;
  coverUrl?: string;
  is_public?: boolean;
  isPublic?: boolean;
  created_at?: string;
  createdAt?: string;
  updated_at?: string;
  updatedAt?: string;
  songs: Song[];
  song_count?: number;
  songCount?: number;
}

export interface User {
  id: string;
  userId: string;
  user_id?: string;
  email: string;
  name: string | null;
  picture: string | null;
  bio: string | null;
  authProvider?: string;
  plan?: string;
  isPro?: boolean;
  createdAt?: string;
  created_at?: string;
  updatedAt?: string;
  updated_at?: string;
}

export interface SubscriptionDetails {
  plan: string;
  isPro: boolean;
  status: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  stripeCustomerId: string | null;
}

export interface UserSettings {
  theme?: string;
  autoplay?: boolean;
  crossfade?: boolean;
  audioQuality?: string;
  saveHistory?: boolean;
  personalized?: boolean;
  notifications?: boolean;
  language?: string;
}

export interface SyncedLyricWord {
  time: number;
  endTime?: number;
  text: string;
}

export interface SyncedLyricLine {
  time: number;
  t?: number;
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

export interface HomeFeedMix {
  id: string;
  title: string;
  genre: string;
  description?: string;
  cover?: string;
  songs: Song[];
}

export interface Artist {
  id?: string;
  name: string;
  image?: string;
  imageUrl?: string;
  picture?: string;
  coverUrl?: string;
  genre?: string;
  rank?: number;
  listeners?: string;
  nb_fan?: number;
  monthlyListeners?: number;
}

export interface Album {
  id?: string;
  name: string;
  title?: string;
  artist: string;
  coverUrl?: string;
  year?: string;
  songs?: Song[];
}

export interface FeedData {
  region?: { countryCode: string; countryName: string };
  popular?: Song[];
  recommended?: Song[];
  new_releases?: Song[];
  mixes?: HomeFeedMix[];
  top_artists?: Artist[];
  genres?: any[];
}

export interface HomeFeedResponse {
  mixes: HomeFeedMix[];
}

export interface HistoryItem {
  id: string;
  user_id?: string;
  userId?: string;
  played_at: string;
  song: Song;
}
