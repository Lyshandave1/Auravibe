import { db } from "./index.js";
import { genres, categories, featuredSlides, topArtistsCache } from "./schema.js";
import { eq } from "drizzle-orm";
import axios from "axios";
import { v4 as uuidv4 } from "uuid";

// Canonical genre descriptors (covers are populated dynamically via live API)
const GENRE_CATALOG = [
  { name: "Pop", slug: "pop", description: "Chart-toppers, catchy hooks, and global pop anthems", order: 1 },
  { name: "Hip-Hop", slug: "hip-hop", description: "Hard-hitting beats, lyrical flow, and hip-hop culture", order: 2 },
  { name: "R&B/Soul", slug: "rnb-soul", description: "Smooth melodies, neo-soul rhythms, and emotional vocals", order: 3 },
  { name: "Rock", slug: "rock", description: "Heavy riffs, timeless anthems, and indie rock staples", order: 4 },
  { name: "Dance", slug: "dance", description: "High-energy electronic, festival drops, and club bangers", order: 5 },
  { name: "Alternative", slug: "alternative", description: "Moody indie sounds, raw guitars, and artistic edge", order: 6 },
  { name: "K-Pop", slug: "k-pop", description: "High-production idols, dazzling visuals, and infectious hooks", order: 7 },
  { name: "Jazz", slug: "jazz", description: "Improvisational brass, smooth swing, and intimate lounge moods", order: 8 },
  { name: "Original Pilipino Music", slug: "opm", description: "Heartfelt kundiman, Manila sound, and modern Pinoy hitmakers", order: 9 },
  { name: "Indie Hits", slug: "indie", description: "Underground gems, bedroom pop, and authentic songwriting", order: 10 },
];

// Canonical category descriptors (covers & top artists are populated dynamically via live API)
const CATEGORY_CATALOG = [
  { name: "Apple Music Radio", description: "Live curated broadcasts and global artist takeovers", color: "from-rose-600 via-red-600 to-amber-600", order: 1 },
  { name: "Pop", description: "Every chart-topping pop sensation and global anthem", color: "from-pink-500 via-rose-500 to-purple-600", order: 2 },
  { name: "Original Pilipino Music", description: "OPM chartbusters, acoustic ballads, and Manila sound", color: "from-amber-500 via-orange-600 to-red-600", order: 3 },
  { name: "Alternative", description: "Independent creators, guitar riffs, and indie vibes", color: "from-emerald-600 via-teal-600 to-cyan-700", order: 4 },
  { name: "Hip-Hop/Rap", description: "The most impactful bars, beats, and cultural anthems", color: "from-orange-600 via-red-700 to-rose-900", order: 5 },
  { name: "R&B", description: "Silky vocals, classic soul, and modern urban rhythm", color: "from-purple-600 via-indigo-700 to-blue-800", colorClass: "from-purple-600 via-indigo-700 to-blue-800", order: 6 },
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

export async function seedInitialData() {
  console.log("Checking seed data in PostgreSQL...");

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

  // Ensure all categories have dynamic artwork from the live API without waiting for clicks
  for (const c of CATEGORY_CATALOG) {
    const existing = await db.query.categories.findFirst({
      where: eq(categories.name, c.name),
    });
    if (!existing || !existing.coverUrl || !existing.topArtist || existing.coverUrl.includes("unsplash.com")) {
      try {
        let genreTerm = `${c.name} hits`;
        const clean = c.name.toLowerCase();
        if (clean.includes("radio")) genreTerm = "today top hits radio";
        else if (clean === "opm" || clean.includes("pilipino")) genreTerm = "opm hits";
        else if (clean.includes("hip-hop") || clean.includes("hip hop")) genreTerm = "hip hop hits";
        else if (clean.includes("r&b")) genreTerm = "r&b hits";
        else if (clean === "pop") genreTerm = "pop hits";

        const res = await axios.get("https://itunes.apple.com/search", {
          params: { term: genreTerm, media: "music", entity: "song", limit: 1 },
          timeout: 4000,
        });
        const top = res.data?.results?.[0];
        if (top) {
          const coverUrl = (top.artworkUrl100 || "")
            .replace("100x100bb.jpg", "600x600bb.jpg")
            .replace("100x100bb.png", "600x600bb.png");
          const topArtist = top.artistName || "";
          await db
            .update(categories)
            .set({ coverUrl, topArtist })
            .where(eq(categories.name, c.name));
        }
      } catch {}
    }
  }

  // Ensure all genres have dynamic live artwork from Apple iTunes API (zero hardcoded images)
  for (const g of GENRE_CATALOG) {
    const existing = await db.query.genres.findFirst({
      where: eq(genres.slug, g.slug),
    });
    if (!existing || !existing.coverUrl || existing.coverUrl.includes("unsplash.com")) {
      try {
        const res = await axios.get("https://itunes.apple.com/search", {
          params: { term: `${g.name} hits`, media: "music", entity: "song", limit: 1 },
          timeout: 4000,
        });
        const top = res.data?.results?.[0];
        if (top) {
          const coverUrl = (top.artworkUrl100 || "")
            .replace("100x100bb.jpg", "600x600bb.jpg")
            .replace("100x100bb.png", "600x600bb.png");
          await db
            .update(genres)
            .set({ coverUrl })
            .where(eq(genres.slug, g.slug));
        }
      } catch {}
    }
  }

  // Dynamically Seed Featured Slides from live Apple iTunes API (zero hardcoded images)
  for (const f of FEATURED_SLIDE_BLUEPRINTS) {
    try {
      const res = await axios.get("https://itunes.apple.com/search", {
        params: { term: f.query, media: "music", entity: "song", limit: 1 },
        timeout: 4000,
      });
      const top = res.data?.results?.[0];
      if (top) {
        const imageUrl = (top.artworkUrl100 || "")
          .replace("100x100bb.jpg", "600x600bb.jpg")
          .replace("100x100bb.png", "600x600bb.png");
        const title = top.trackName || f.fallbackTitle;
        const subtitle = top.artistName || f.fallbackArtist;
        const description = `Stream the latest hit "${title}" by ${subtitle} on Music.`;

        await db
          .insert(featuredSlides)
          .values({
            id: f.id,
            title,
            subtitle,
            badge: f.badge,
            description,
            imageUrl,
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
              imageUrl,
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

  // Dynamically Seed Top Artists Cache from live Apple iTunes API (zero hardcoded images)
  try {
    const res = await axios.get("https://itunes.apple.com/search", {
      params: { term: "top hits", media: "music", entity: "song", limit: 40 },
      timeout: 4000,
    });
    const songs = res.data?.results || [];
    const seenArtists = new Set<string>();
    const dynamicArtists: Array<{ name: string; image: string; genre: string }> = [];

    for (const s of songs) {
      if (s.artistName && !seenArtists.has(s.artistName.toLowerCase())) {
        seenArtists.add(s.artistName.toLowerCase());
        const image = (s.artworkUrl100 || "")
          .replace("100x100bb.jpg", "600x600bb.jpg")
          .replace("100x100bb.png", "600x600bb.png");
        dynamicArtists.push({
          name: s.artistName,
          image,
          genre: s.primaryGenreName || "Music",
        });
        if (dynamicArtists.length >= 10) break;
      }
    }

    if (dynamicArtists.length > 0) {
      await db
        .insert(topArtistsCache)
        .values({
          id: "top_artists",
          artists: dynamicArtists,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: topArtistsCache.id,
          set: { artists: dynamicArtists, updatedAt: new Date() },
        });
    }
  } catch (err: any) {
    console.warn("Dynamic top artists seed warning:", err?.message);
  }

  console.log("Default seeds populated successfully.");
}

if (process.argv[1]?.includes("seed")) {
  seedInitialData()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("Seed error:", err);
      process.exit(1);
    });
}
