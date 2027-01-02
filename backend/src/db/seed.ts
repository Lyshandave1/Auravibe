import { db } from "./index.js";
import { genres, categories, featuredSlides, feedCache } from "./schema.js";
import { eq, sql } from "drizzle-orm";
import axios from "axios";
import { v4 as uuidv4 } from "uuid";

// Canonical genre descriptors (covers are populated dynamically via live API)
const GENRE_CATALOG = [
  { name: "Original Pilipino Music", slug: "opm", description: "Heartfelt kundiman, Manila sound, and modern Pinoy hitmakers", order: 1 },
  { name: "Pop", slug: "pop", description: "Chart-toppers, catchy hooks, and global pop anthems", order: 2 },
  { name: "Indie Hits", slug: "indie", description: "Underground gems, bedroom pop, and authentic songwriting", order: 3 },
  { name: "R&B/Soul", slug: "rnb-soul", description: "Smooth melodies, neo-soul rhythms, and emotional vocals", order: 4 },
  { name: "Hip-Hop", slug: "hip-hop", description: "Hard-hitting beats, lyrical flow, and hip-hop culture", order: 5 },
  { name: "K-Pop", slug: "k-pop", description: "High-production idols, dazzling visuals, and infectious hooks", order: 6 },
  { name: "Rock", slug: "rock", description: "Heavy riffs, timeless anthems, and indie rock staples", order: 7 },
  { name: "Dance", slug: "dance", description: "High-energy electronic, festival drops, and club bangers", order: 8 },
  { name: "Alternative", slug: "alternative", description: "Moody indie sounds, raw guitars, and artistic edge", order: 9 },
  { name: "Jazz", slug: "jazz", description: "Improvisational brass, smooth swing, and intimate lounge moods", order: 10 },
];

// Canonical category descriptors (covers & top artists are populated dynamically via live API)
const CATEGORY_CATALOG = [
  { name: "Apple Music Radio", description: "Live curated broadcasts and global artist takeovers", color: "from-rose-600 via-red-600 to-amber-600", order: 1 },
  { name: "Pop", description: "Every chart-topping pop sensation and global anthem", color: "from-pink-500 via-rose-500 to-purple-600", order: 2 },
  { name: "Original Pilipino Music", description: "OPM chartbusters, acoustic ballads, and Manila sound", color: "from-amber-500 via-orange-600 to-red-600", order: 3 },
  { name: "Alternative", description: "Independent creators, guitar riffs, and indie vibes", color: "from-emerald-600 via-teal-600 to-cyan-700", order: 4 },
  { name: "Hip-Hop/Rap", description: "The most impactful bars, beats, and cultural anthems", color: "from-orange-600 via-red-700 to-rose-900", order: 5 },
  { name: "R&B", description: "Silky vocals, classic soul, and modern urban rhythm", color: "from-purple-600 via-indigo-700 to-blue-800", order: 6 },
  { name: "Rock", description: "Stadium roar, driving drums, and blistering electric solos", color: "from-red-700 via-stone-800 to-zinc-900", order: 7 },
  { name: "Film, TV & Stage", description: "Cinematic scores, soundtracks, and Broadway anthems", color: "from-blue-600 via-indigo-800 to-violet-950", order: 8 },
  { name: "Charts", description: "Top 100 global trending rankings and viral songs", color: "from-cyan-600 via-blue-700 to-indigo-800", order: 9 },
  { name: "Sing", description: "Sing-along favorites, a cappella covers, and vocal magic", color: "from-yellow-500 via-amber-600 to-red-600", order: 10 },
  { name: "Spatial Audio", description: "Multi-dimensional immersive audio experiences", color: "from-slate-700 via-zinc-800 to-stone-900", order: 11 },
  { name: "Apple Music Live", description: "Exclusive concert sets and unforgettable live performances", color: "from-violet-600 via-purple-700 to-fuchsia-800", order: 12 },
  { name: "Love", description: "Romantic ballads, heartwarming duets, and love confessions", color: "from-rose-500 via-pink-600 to-red-700", order: 13 },
  { name: "Party", description: "High-octane party heaters, dancefloor beats, and weekend bangers", color: "from-fuchsia-600 via-pink-600 to-orange-500", order: 14 },
  { name: "Chill & Acoustic", description: "Mellow acoustics, gentle guitar picking, and soothing vocal tone", color: "from-teal-600 via-emerald-700 to-green-800", order: 15 },
  { name: "EDM & Dance", description: "Festival mainstages, pumping drops, and high-energy synthesizers", color: "from-cyan-500 via-blue-600 to-purple-700", order: 16 },
  { name: "K-Pop", description: "Global K-pop phenomenon, dance choreography, and idol groups", color: "from-pink-600 via-fuchsia-600 to-purple-700", order: 17 },
  { name: "Indie Hits", description: "Raw bedroom rock, indie favorites, and underground anthems", color: "from-amber-600 via-yellow-600 to-lime-700", order: 18 },
  { name: "Jazz & Blues", description: "Timeless swing, saxophone solos, and modern jazz balladry", color: "from-amber-800 via-orange-900 to-zinc-900", order: 19 },
  { name: "Workout & Energy", description: "Unstoppable workout motivation, fast BPM, and gym energy", color: "from-red-600 via-orange-600 to-amber-700", order: 20 },
  { name: "Country", description: "Acoustic storytelling, heartland anthems, and modern country", color: "from-amber-700 via-yellow-800 to-orange-900", order: 21 },
  { name: "Latin", description: "Reggaeton, Latin pop, sultry rhythms, and urban Latin trap", color: "from-red-500 via-orange-500 to-yellow-500", order: 22 },
  { name: "Classical", description: "Peaceful piano compositions, orchestral masterpieces, and strings", color: "from-slate-600 via-gray-700 to-zinc-800", order: 23 },
  { name: "Reggae & Dancehall", description: "Island roots, heavy dub basslines, and dancehall rhythms", color: "from-green-600 via-yellow-500 to-red-600", order: 24 },
  { name: "Metal", description: "Crushing guitar distortion, thrash metal speed, and heavy breakdowns", color: "from-zinc-800 via-neutral-900 to-black", order: 25 },
  { name: "Anime & Soundtrack", description: "J-Pop anime themes, emotional orchestral endings, and Japanese pop", color: "from-indigo-500 via-violet-600 to-pink-600", order: 26 },
  { name: "Gospel & Christian", description: "Uplifting praise, choral anthems, and modern worship", color: "from-sky-500 via-blue-600 to-indigo-700", order: 27 },
  { name: "Acoustic Covers", description: "Stripped-down acoustic renditions of global chart hits", color: "from-stone-500 via-amber-600 to-orange-700", order: 28 },
  { name: "Lo-Fi & Study", description: "Chill lo-fi beats, gentle crackle, and relaxing study vibes", color: "from-violet-700 via-purple-800 to-indigo-900", order: 29 },
  { name: "Throwback Hits", description: "Legendary 80s, 90s, and 2000s classics that defined generations", color: "from-orange-500 via-rose-600 to-purple-700", order: 30 },
];
// Dynamic Featured Slide Blueprints (artwork and songs resolved dynamically from live Apple iTunes API)
const FEATURED_SLIDE_BLUEPRINTS = [
  {
    id: "hero_trending_opm",
    query: "opm hits",
    badge: "TRENDING OPM",
    fallbackTitle: "Trending OPM",
    fallbackArtist: "OPM Artists",
    order: 1,
  },
  {
    id: "hero_global_spotlight",
    query: "today top hits",
    badge: "GLOBAL SPOTLIGHT",
    fallbackTitle: "Global Spotlight",
    fallbackArtist: "Top Hits",
    order: 2,
  },
  {
    id: "hero_late_night",
    query: "r&b hits",
    badge: "LATE NIGHT VIBES",
    fallbackTitle: "R&B Late Night",
    fallbackArtist: "R&B Artists",
    order: 3,
  },
  {
    id: "hero_pop_spotlight",
    query: "pop hits",
    badge: "POP SPOTLIGHT",
    fallbackTitle: "Pop Hits",
    fallbackArtist: "Pop Stars",
    order: 4,
  },
];

export async function ensureSchemaTables() {
  await db.execute(sql`CREATE EXTENSION IF NOT EXISTS pg_trgm;`).catch((err) => {
    console.warn("pg_trgm extension notice:", err?.message);
  });

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      name TEXT,
      picture TEXT,
      bio TEXT DEFAULT '',
      auth_provider TEXT NOT NULL DEFAULT 'google',
      plan TEXT NOT NULL DEFAULT 'free',
      stripe_customer_id TEXT,
      stripe_subscription_id TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS user_sessions (
      id TEXT PRIMARY KEY,
      session_token TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_token ON user_sessions(session_token);
    CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON user_sessions(expires_at);

    CREATE TABLE IF NOT EXISTS user_settings (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(user_id) ON DELETE CASCADE,
      theme TEXT NOT NULL DEFAULT 'dark',
      autoplay BOOLEAN NOT NULL DEFAULT TRUE,
      crossfade BOOLEAN NOT NULL DEFAULT FALSE,
      audio_quality TEXT NOT NULL DEFAULT 'high',
      save_history BOOLEAN NOT NULL DEFAULT TRUE,
      personalized BOOLEAN NOT NULL DEFAULT TRUE,
      notifications BOOLEAN NOT NULL DEFAULT TRUE,
      language TEXT NOT NULL DEFAULT 'en',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(user_id) ON DELETE CASCADE,
      stripe_customer_id TEXT NOT NULL,
      stripe_subscription_id TEXT UNIQUE,
      stripe_price_id TEXT,
      status TEXT NOT NULL DEFAULT 'free',
      plan TEXT NOT NULL DEFAULT 'free',
      current_period_start TIMESTAMPTZ,
      current_period_end TIMESTAMPTZ,
      cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(user_id);
    CREATE INDEX IF NOT EXISTS idx_subscriptions_customer ON subscriptions(stripe_customer_id);
    CREATE INDEX IF NOT EXISTS idx_subscriptions_sub ON subscriptions(stripe_subscription_id);

    CREATE TABLE IF NOT EXISTS songs (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      artist TEXT NOT NULL,
      album TEXT DEFAULT '',
      cover_url TEXT DEFAULT '',
      audio_url TEXT DEFAULT '',
      duration INTEGER NOT NULL DEFAULT 0,
      genre TEXT DEFAULT '',
      source TEXT NOT NULL DEFAULT 'itunes',
      provider_id TEXT DEFAULT '',
      playback_mode TEXT NOT NULL DEFAULT 'resolver',
      availability TEXT NOT NULL DEFAULT 'fallback',
      license TEXT DEFAULT '',
      source_url TEXT DEFAULT '',
      lyrics TEXT DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_songs_genre ON songs(genre);
    CREATE INDEX IF NOT EXISTS idx_songs_title_trgm ON songs USING gin (title gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS idx_songs_artist_trgm ON songs USING gin (artist gin_trgm_ops);

    CREATE TABLE IF NOT EXISTS playlists (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      cover_url TEXT DEFAULT '',
      is_public BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_playlists_user ON playlists(user_id);

    CREATE TABLE IF NOT EXISTS playlist_tracks (
      id TEXT PRIMARY KEY,
      playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
      song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
      track_order INTEGER NOT NULL,
      added_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_playlist_song_unique ON playlist_tracks(playlist_id, song_id);
    CREATE INDEX IF NOT EXISTS idx_playlist_order ON playlist_tracks(playlist_id, track_order);

    CREATE TABLE IF NOT EXISTS favorites (
      user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
      song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
      added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, song_id)
    );
    CREATE INDEX IF NOT EXISTS idx_favorites_user_added ON favorites(user_id, added_at);

    CREATE TABLE IF NOT EXISTS listening_history (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
      song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
      played_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_history_user_played ON listening_history(user_id, played_at);

    CREATE TABLE IF NOT EXISTS user_uploads (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
      filename TEXT NOT NULL,
      title TEXT NOT NULL,
      artist TEXT NOT NULL,
      album TEXT DEFAULT '',
      duration INTEGER NOT NULL DEFAULT 0,
      mime_type TEXT NOT NULL,
      storage_path TEXT NOT NULL,
      is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_uploads_user_active ON user_uploads(user_id, is_deleted);

    CREATE TABLE IF NOT EXISTS followed_artists (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
      artist_name TEXT NOT NULL,
      cover_url TEXT DEFAULT '',
      followed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_user_artist_unique ON followed_artists(user_id, artist_name);
    CREATE INDEX IF NOT EXISTS idx_followed_artists_user ON followed_artists(user_id);

    CREATE TABLE IF NOT EXISTS genres (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      slug TEXT NOT NULL UNIQUE,
      description TEXT DEFAULT '',
      cover_url TEXT DEFAULT '',
      "order" INTEGER NOT NULL DEFAULT 0,
      active BOOLEAN NOT NULL DEFAULT TRUE
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT DEFAULT '',
      cover_url TEXT DEFAULT '',
      color TEXT DEFAULT '',
      top_artist TEXT DEFAULT '',
      "order" INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS featured_slides (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      subtitle TEXT DEFAULT '',
      badge TEXT DEFAULT '',
      description TEXT DEFAULT '',
      image_url TEXT NOT NULL,
      song_id TEXT,
      action_url TEXT DEFAULT '',
      "order" INTEGER NOT NULL DEFAULT 0,
      active BOOLEAN NOT NULL DEFAULT TRUE
    );

    CREATE TABLE IF NOT EXISTS lyrics_cache (
      key TEXT PRIMARY KEY,
      synced JSONB,
      plain TEXT,
      found BOOLEAN NOT NULL DEFAULT FALSE,
      expire_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_lyrics_expire ON lyrics_cache(expire_at);

    CREATE TABLE IF NOT EXISTS youtube_cache (
      key TEXT PRIMARY KEY,
      video_ids JSONB NOT NULL,
      expire_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_youtube_expire ON youtube_cache(expire_at);

    CREATE TABLE IF NOT EXISTS search_cache (
      key TEXT PRIMARY KEY,
      data JSONB NOT NULL,
      expire_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_search_expire ON search_cache(expire_at);

    CREATE TABLE IF NOT EXISTS artist_cache (
      name_key TEXT PRIMARY KEY,
      artist_info JSONB NOT NULL,
      top_tracks JSONB NOT NULL,
      albums JSONB NOT NULL,
      expire_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_artist_expire ON artist_cache(expire_at);

    CREATE TABLE IF NOT EXISTS feed_cache (
      id TEXT PRIMARY KEY,
      mixes JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS top_artists_cache (
      id TEXT PRIMARY KEY,
      artists JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS translations_cache (
      lang TEXT PRIMARY KEY,
      translations JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS feedbacks (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(user_id) ON DELETE SET NULL,
      user_email TEXT,
      user_name TEXT,
      category TEXT NOT NULL DEFAULT 'general',
      message TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_feedbacks_created_at ON feedbacks(created_at);
  `);
}

let seedArtworkPromise: Promise<void> = Promise.resolve();

export function waitForSeedArtworkDone(): Promise<void> {
  return seedArtworkPromise;
}

export async function seedInitialData() {
  console.log("Checking schema and seed data in PostgreSQL...");
  await ensureSchemaTables();

  // Eagerly purge stale pre-v9 cached searches, pre-v7 category caches, and legacy home/artist caches on boot
  // so deployments serve 100% clean dynamic data immediately on the very first request
  await Promise.all([
    db.execute(sql`DELETE FROM lyrics_cache WHERE key NOT LIKE 'v9:%'`).catch(() => {}),
    db.execute(sql`DELETE FROM youtube_cache WHERE key NOT LIKE 'v9:%'`).catch(() => {}),
    db.execute(sql`DELETE FROM search_cache WHERE key NOT LIKE 'search_v14:%'`).catch(() => {}),
    db.execute(sql`DELETE FROM artist_cache WHERE name_key NOT LIKE 'artist_v10:%' AND name_key NOT LIKE 'artist_v12:%'`).catch(() => {}),
    db
      .execute(
        sql`DELETE FROM feed_cache WHERE id NOT LIKE 'home_feed_full_v18:%' AND id NOT LIKE 'dynamic_categories_v8:%' AND id NOT LIKE 'meta:%'`
      )
      .catch(() => {}),
    db.execute(sql`DELETE FROM top_artists_cache WHERE id NOT LIKE 'top_artists_v14:%'`).catch(() => {}),
  ]);

  // One-time migration: clear legacy static/compilation category covers so dynamic #1 lead-artist covers populate cleanly
  let needsOneTimeCategoryReset = false;
  try {
    const marker = await db.query.feedCache.findFirst({
      where: eq(feedCache.id, "meta:artwork_seed_v8"),
    });
    if (!marker) {
      needsOneTimeCategoryReset = true;
      await db.execute(sql`UPDATE categories SET cover_url = '', top_artist = ''`).catch(() => {});
    }
  } catch {}

  // Seed Genres without overwriting dynamic API artwork
  for (const g of GENRE_CATALOG) {
    await db
      .insert(genres)
      .values({
        id: uuidv4(),
        name: g.name,
        slug: g.slug,
        description: g.description,
        coverUrl: "",
        order: g.order,
        active: true,
      })
      .onConflictDoUpdate({
        target: genres.slug,
        set: {
          name: g.name,
          description: g.description,
          order: g.order,
          active: true,
        },
      });
  }

  // Seed Categories without overwriting dynamic API artwork and top artists
  for (const c of CATEGORY_CATALOG) {
    await db
      .insert(categories)
      .values({
        id: uuidv4(),
        name: c.name,
        description: c.description,
        color: c.color,
        coverUrl: "",
        topArtist: "",
        order: c.order,
      })
      .onConflictDoUpdate({
        target: categories.name,
        set: {
          description: c.description,
          color: c.color,
          order: c.order,
        },
      });
  }

  // Enrich missing dynamic artwork asynchronously and expose completion promise so boot pre-warm paces cleanly
  seedArtworkPromise = enrichDynamicCatalogArtwork(needsOneTimeCategoryReset).catch((err) =>
    console.warn("Background catalog artwork enrichment warning:", err?.message)
  );

  console.log("Default seeds populated successfully.");
}

async function enrichDynamicCatalogArtwork(markMigrationDone = false) {
  const blockedCoverMetaRegex =
    /\b(?:kids|children|nursery|lullaby|baby|toddler|relaxing guitar|sleep music|white noise|karaoke|tribute|soundtrack|golden love songs|nonoy zuniga|bounce patrol|cocomelon|greatest hits|compilation|best of|various artists|remastered 2011|acoustic hits|mga kantang|oldies|toy story)\b/i;

  const pickCleanArtworkTrack = (results: any[], usedCovers: Set<string>): any | null => {
    for (const item of results) {
      if (!item?.artworkUrl100 || !item?.artistName || !item?.trackName) continue;
      const genre = String(item.primaryGenreName || "");
      const meta = `${item.trackName} ${item.collectionName || ""} ${item.artistName} ${genre}`;
      if (/children|karaoke|spoken/i.test(genre) || blockedCoverMetaRegex.test(meta)) continue;
      const hiRes = String(item.artworkUrl100)
        .replace("100x100bb.jpg", "600x600bb.jpg")
        .replace("100x100bb.png", "600x600bb.png");
      if (usedCovers.has(hiRes)) continue;
      return { ...item, hiRes };
    }
    return null;
  };

  const pickCleanDeezerTrack = (results: any[], usedCovers: Set<string>): any | null => {
    for (const dt of results) {
      const hiRes = dt?.album?.cover_xl || dt?.album?.cover_big || "";
      const artistName = dt?.artist?.name || "";
      const trackName = dt?.title || "";
      const colName = dt?.album?.title || "";
      if (!hiRes || !artistName || !trackName) continue;
      const meta = `${trackName} ${colName} ${artistName}`;
      if (blockedCoverMetaRegex.test(meta)) continue;
      if (usedCovers.has(hiRes)) continue;
      return { hiRes, artistName, trackName };
    }
    return null;
  };

  const fetchCleanArtwork = async (
    queryTerm: string,
    fallbackTerm: string,
    usedCovers: Set<string>
  ): Promise<{ hiRes: string; artistName: string; trackName: string } | null> => {
    // 1. Try Deezer first (600 req/min quota — immune to shared cloud datacenter IP 429 blocks on Railway!)
    for (const q of [queryTerm, fallbackTerm]) {
      if (!q) continue;
      const dzRes = await axios
        .get("https://api.deezer.com/search", {
          params: { q, limit: 20 },
          timeout: 4000,
        })
        .catch(() => null);
      const dzChosen = pickCleanDeezerTrack(dzRes?.data?.data || [], usedCovers);
      if (dzChosen) return dzChosen;
    }

    // 2. Fallback to Apple iTunes PH Store
    const itRes = await axios
      .get("https://itunes.apple.com/search", {
        params: { term: queryTerm, country: "PH", media: "music", entity: "song", limit: 20 },
        timeout: 4500,
      })
      .catch(() => null);
    return pickCleanArtworkTrack(itRes?.data?.results || [], usedCovers);
  };

  // Category covers & #1 lead artists are computed dynamically from live regional charts & category pools in getLocalizedCategories()
  const usedGenreCovers = new Set<string>();
  for (const g of GENRE_CATALOG) {
    try {
      const term =
        g.slug === "opm"
          ? "OPM Pinoy Hits"
          : g.slug === "hip-hop"
            ? "Pinoy Rap Hits"
            : g.slug === "indie"
              ? "OPM Indie Pop"
              : `${g.name} Hits`;
      const chosen = await fetchCleanArtwork(term, g.name, usedGenreCovers);
      if (chosen) {
        usedGenreCovers.add(chosen.hiRes);
        await db.update(genres).set({ coverUrl: chosen.hiRes }).where(eq(genres.slug, g.slug));
      }
      await new Promise((r) => setTimeout(r, 110));
    } catch {}
  }

  const usedSlideCovers = new Set<string>();
  for (const f of FEATURED_SLIDE_BLUEPRINTS) {
    try {
      const chosen = await fetchCleanArtwork(f.query, f.fallbackTitle, usedSlideCovers);
      if (chosen) {
        usedSlideCovers.add(chosen.hiRes);
        const title = chosen.trackName || f.fallbackTitle;
        const subtitle = chosen.artistName || f.fallbackArtist;
        const description = `Stream "${title}" by ${subtitle} on Auravibe.`;

        await db
          .insert(featuredSlides)
          .values({
            id: f.id,
            title,
            subtitle,
            badge: f.badge,
            description,
            imageUrl: chosen.hiRes,
            actionUrl: subtitle,
            order: f.order,
            active: true,
          })
          .onConflictDoUpdate({
            target: featuredSlides.id,
            set: {
              title,
              subtitle,
              badge: f.badge,
              description,
              imageUrl: chosen.hiRes,
              actionUrl: subtitle,
              order: f.order,
              active: true,
            },
          });
      }
    } catch (err: any) {
      console.warn(`Dynamic slide fetch warning for ${f.id}:`, err?.message);
    }
  }

  if (markMigrationDone) {
    await db
      .insert(feedCache)
      .values({ id: "meta:artwork_seed_v8", mixes: { version: 8 }, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: feedCache.id,
        set: { mixes: { version: 8 }, updatedAt: new Date() },
      })
      .catch(() => {});
  }
}

if (process.argv[1]?.includes("seed")) {
  seedInitialData()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("Seed error:", err);
      process.exit(1);
    });
}
