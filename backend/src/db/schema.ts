import {
  pgTable,
  text,
  integer,
  boolean,
  timestamp,
  primaryKey,
  uniqueIndex,
  index,
  jsonb,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

// ==================== 1. USERS, AUTH & SETTINGS ====================
export const users = pgTable("users", {
  id: text("id").primaryKey(), // Internal UUID
  userId: text("user_id").notNull().unique(), // Google Sub ID / Firebase UID
  email: text("email").notNull().unique(),
  name: text("name"),
  picture: text("picture"),
  bio: text("bio").default(""),
  authProvider: text("auth_provider").default("google").notNull(), // google | firebase
  plan: text("plan").default("free").notNull(), // free | premium
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const userSessions = pgTable(
  "user_sessions",
  {
    id: text("id").primaryKey(),
    sessionToken: text("session_token").notNull().unique(),
    userId: text("user_id")
      .notNull()
      .references(() => users.userId, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_sessions_token").on(t.sessionToken),
    index("idx_sessions_expiry").on(t.expiresAt),
  ]
);

export const userSettings = pgTable("user_settings", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .unique()
    .references(() => users.userId, { onDelete: "cascade" }),
  theme: text("theme").default("dark").notNull(),
  autoplay: boolean("autoplay").default(true).notNull(),
  crossfade: boolean("crossfade").default(false).notNull(),
  audioQuality: text("audio_quality").default("high").notNull(),
  saveHistory: boolean("save_history").default(true).notNull(),
  personalized: boolean("personalized").default(true).notNull(),
  notifications: boolean("notifications").default(true).notNull(),
  language: text("language").default("en").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => users.userId, { onDelete: "cascade" }),
    stripeCustomerId: text("stripe_customer_id").notNull(),
    stripeSubscriptionId: text("stripe_subscription_id").unique(),
    stripePriceId: text("stripe_price_id"),
    status: text("status").default("free").notNull(), // active | trialing | past_due | canceled | free
    plan: text("plan").default("free").notNull(), // free | premium
    currentPeriodStart: timestamp("current_period_start", { withTimezone: true }),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_subscriptions_user").on(t.userId),
    index("idx_subscriptions_customer").on(t.stripeCustomerId),
    index("idx_subscriptions_sub").on(t.stripeSubscriptionId),
  ]
);

// ==================== 2. CANONICAL SONGS CATALOG ====================
export const songs = pgTable(
  "songs",
  {
    id: text("id").primaryKey(), // Canonical ID (iTunes trackId, upload ID, atbp.)
    title: text("title").notNull(),
    artist: text("artist").notNull(),
    album: text("album").default(""),
    coverUrl: text("cover_url").default(""),
    audioUrl: text("audio_url").default(""),
    duration: integer("duration").default(0).notNull(),
    genre: text("genre").default(""),
    source: text("source").default("itunes").notNull(), // itunes | youtube | upload | audius | jamendo | navidrome
    providerId: text("provider_id").default(""),
    playbackMode: text("playback_mode").default("resolver").notNull(), // direct | resolver
    availability: text("availability").default("fallback").notNull(),
    license: text("license").default(""),
    sourceUrl: text("source_url").default(""),
    lyrics: text("lyrics").default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_songs_genre").on(t.genre),
    index("idx_songs_title_trgm").using("gin", sql`title gin_trgm_ops`),
    index("idx_songs_artist_trgm").using("gin", sql`artist gin_trgm_ops`),
  ]
);

// ==================== 3. PLAYLISTS & ORDERED TRACKS ====================
export const playlists = pgTable(
  "playlists",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.userId, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").default(""),
    coverUrl: text("cover_url").default(""),
    isPublic: boolean("is_public").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_playlists_user").on(t.userId)]
);

export const playlistTracks = pgTable(
  "playlist_tracks",
  {
    id: text("id").primaryKey(),
    playlistId: text("playlist_id")
      .notNull()
      .references(() => playlists.id, { onDelete: "cascade" }),
    songId: text("song_id")
      .notNull()
      .references(() => songs.id, { onDelete: "cascade" }),
    trackOrder: integer("track_order").notNull(),
    addedAt: timestamp("added_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("idx_playlist_song_unique").on(t.playlistId, t.songId),
    index("idx_playlist_order").on(t.playlistId, t.trackOrder),
  ]
);

// ==================== 4. FAVORITES, HISTORY & UPLOADS ====================
export const favorites = pgTable(
  "favorites",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.userId, { onDelete: "cascade" }),
    songId: text("song_id")
      .notNull()
      .references(() => songs.id, { onDelete: "cascade" }),
    addedAt: timestamp("added_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.songId] }),
    index("idx_favorites_user_added").on(t.userId, t.addedAt),
  ]
);

export const listeningHistory = pgTable(
  "listening_history",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.userId, { onDelete: "cascade" }),
    songId: text("song_id")
      .notNull()
      .references(() => songs.id, { onDelete: "cascade" }),
    playedAt: timestamp("played_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_history_user_played").on(t.userId, t.playedAt)]
);

export const userUploads = pgTable(
  "user_uploads",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.userId, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    title: text("title").notNull(),
    artist: text("artist").notNull(),
    album: text("album").default(""),
    duration: integer("duration").default(0).notNull(),
    mimeType: text("mime_type").notNull(),
    storagePath: text("storage_path").notNull(),
    isDeleted: boolean("is_deleted").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_uploads_user_active").on(t.userId, t.isDeleted)]
);

export const followedArtists = pgTable(
  "followed_artists",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.userId, { onDelete: "cascade" }),
    artistName: text("artist_name").notNull(),
    coverUrl: text("cover_url").default(""),
    followedAt: timestamp("followed_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("idx_user_artist_unique").on(t.userId, t.artistName),
    index("idx_followed_artists_user").on(t.userId),
  ]
);

// ==================== 5. DISCOVERY CONTENT ====================
export const genres = pgTable("genres", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  slug: text("slug").notNull().unique(),
  description: text("description").default(""),
  coverUrl: text("cover_url").default(""),
  order: integer("order").default(0).notNull(),
  active: boolean("active").default(true).notNull(),
});

export const categories = pgTable("categories", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  description: text("description").default(""),
  coverUrl: text("cover_url").default(""),
  color: text("color").default(""),
  topArtist: text("top_artist").default(""),
  order: integer("order").default(0).notNull(),
});

export const featuredSlides = pgTable("featured_slides", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  subtitle: text("subtitle").default(""),
  badge: text("badge").default(""),
  description: text("description").default(""),
  imageUrl: text("image_url").notNull(),
  songId: text("song_id"),
  actionUrl: text("action_url").default(""),
  order: integer("order").default(0).notNull(),
  active: boolean("active").default(true).notNull(),
});

// ==================== 6. PERSISTENT CACHE TABLES ====================
export const lyricsCache = pgTable(
  "lyrics_cache",
  {
    key: text("key").primaryKey(), // "artist|title"
    synced: jsonb("synced"), // [{ time: number, text: string }]
    plain: text("plain"),
    found: boolean("found").default(false).notNull(),
    expireAt: timestamp("expire_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_lyrics_expire").on(t.expireAt)]
);

export const youtubeCache = pgTable(
  "youtube_cache",
  {
    key: text("key").primaryKey(), // "artist|title"
    videoIds: jsonb("video_ids").notNull(), // string[]
    expireAt: timestamp("expire_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_youtube_expire").on(t.expireAt)]
);

export const searchCache = pgTable(
  "search_cache",
  {
    key: text("key").primaryKey(), // "query|limit"
    data: jsonb("data").notNull(), // Song[]
    expireAt: timestamp("expire_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_search_expire").on(t.expireAt)]
);

export const artistCache = pgTable(
  "artist_cache",
  {
    nameKey: text("name_key").primaryKey(),
    artistInfo: jsonb("artist_info").notNull(),
    topTracks: jsonb("top_tracks").notNull(),
    albums: jsonb("albums").notNull(),
    expireAt: timestamp("expire_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_artist_expire").on(t.expireAt)]
);

export const feedCache = pgTable("feed_cache", {
  id: text("id").primaryKey(), // "home_feed"
  mixes: jsonb("mixes").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const topArtistsCache = pgTable("top_artists_cache", {
  id: text("id").primaryKey(), // "top_artists"
  artists: jsonb("artists").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const translationsCache = pgTable("translations_cache", {
  lang: text("lang").primaryKey(), // "en", "tl", "es"
  translations: jsonb("translations").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const feedbacks = pgTable(
  "feedbacks",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").references(() => users.userId, { onDelete: "set null" }),
    userEmail: text("user_email"),
    userName: text("user_name"),
    category: text("category").default("general").notNull(),
    message: text("message").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_feedbacks_created_at").on(t.createdAt)]
);

// ==================== 7. RELATIONS ====================
export const usersRelations = relations(users, ({ many, one }) => ({
  sessions: many(userSessions),
  settings: one(userSettings),
  subscription: one(subscriptions),
  playlists: many(playlists),
  favorites: many(favorites),
  history: many(listeningHistory),
  uploads: many(userUploads),
  followedArtists: many(followedArtists),
}));

export const subscriptionsRelations = relations(subscriptions, ({ one }) => ({
  user: one(users, { fields: [subscriptions.userId], references: [users.userId] }),
}));

export const playlistsRelations = relations(playlists, ({ one, many }) => ({
  user: one(users, { fields: [playlists.userId], references: [users.userId] }),
  tracks: many(playlistTracks),
}));

export const playlistTracksRelations = relations(playlistTracks, ({ one }) => ({
  playlist: one(playlists, { fields: [playlistTracks.playlistId], references: [playlists.id] }),
  song: one(songs, { fields: [playlistTracks.songId], references: [songs.id] }),
}));

export const favoritesRelations = relations(favorites, ({ one }) => ({
  user: one(users, { fields: [favorites.userId], references: [users.userId] }),
  song: one(songs, { fields: [favorites.songId], references: [songs.id] }),
}));

export const historyRelations = relations(listeningHistory, ({ one }) => ({
  user: one(users, { fields: [listeningHistory.userId], references: [users.userId] }),
  song: one(songs, { fields: [listeningHistory.songId], references: [songs.id] }),
}));

export const followedArtistsRelations = relations(followedArtists, ({ one }) => ({
  user: one(users, { fields: [followedArtists.userId], references: [users.userId] }),
}));
