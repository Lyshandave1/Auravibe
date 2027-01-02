export interface Song {
  id: string;
  title: string;
  artist: string;
  album: string;
  coverUrl: string;
  audioUrl: string;
  duration: number;
  genre?: string;
  source?: string;
  providerId?: string;
  playbackMode?: string;
  added_at?: string;
  addedAt?: string;
}

export interface Playlist {
  id: string;
  userId?: string;
  name: string;
  description?: string;
  cover_url?: string;
  coverUrl?: string;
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
  plan?: string;
  isPro?: boolean;
  createdAt?: string;
  created_at?: string;
}

export interface SubscriptionDetails {
  plan: string;
  isPro: boolean;
  status: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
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

export interface SyncedLyricLine {
  time: number;
  t?: number;
  endTime?: number;
  text: string;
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
  genre?: string;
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
  monthlyListeners?: number;
}

export interface CategoryItem {
  id?: string;
  name: string;
  slug?: string;
  description?: string;
  image?: string;
  imageUrl?: string;
  coverUrl?: string;
  color?: string;
}

export interface FeaturedSlide {
  id?: string;
  badge?: string;
  title: string;
  subtitle?: string;
  artist?: string;
  image?: string;
  imageUrl?: string;
  coverUrl?: string;
  song?: Song;
}

export interface FeedData {
  region?: { countryCode: string; countryName: string };
  popular?: Song[];
  recommended?: Song[];
  new_releases?: Song[];
  mixes?: HomeFeedMix[];
  top_artists?: Artist[];
  genres?: { id?: string; name: string; slug?: string }[];
}

export interface HistoryItem {
  id?: string;
  played_at?: string;
  song: Song;
}

export interface UserStats {
  totalPlays?: number;
  songsPlayed?: number;
  favoritesCount?: number;
  playlistsCount?: number;
  topArtistsCount?: number;
  topArtists?: { artist: string; plays: number }[];
}
