import axios from "axios";
import { db } from "../db/index.js";
import {
  genres,
  categories,
  featuredSlides,
  feedCache,
  topArtistsCache,
  songs,
} from "../db/schema.js";
import { eq, asc, desc } from "drizzle-orm";
import NodeCache from "node-cache";
import { Song } from "../types.js";

// L1 In-Memory Cache (15-min TTL)
const l1Cache = new NodeCache({ stdTTL: 900, checkperiod: 120 });

export function normalizeItunesTrack(item: any): Song {
  const artwork = (item.artworkUrl100 || "")
    .replace("100x100bb.jpg", "600x600bb.jpg")
    .replace("100x100bb.png", "600x600bb.png");

  return {
    id: String(item.trackId || item.collectionId || Math.random().toString(36).substring(2)),
    title: item.trackName || item.collectionName || "Untitled",
    artist: item.artistName || "Unknown Artist",
    album: item.collectionName || "",
    coverUrl: artwork,
    audioUrl: item.previewUrl || "",
    duration: Math.round((item.trackTimeMillis || 0) / 1000),
    genre: item.primaryGenreName || "",
    source: "itunes",
    providerId: String(item.trackId || ""),
    playbackMode: "resolver",
    availability: "full",
    license: "",
    sourceUrl: item.trackViewUrl || "",
    lyrics: "",
  };
}

export interface SearchResult {
  songs: Song[];
  artists: Array<{ id: string; name: string; imageUrl?: string }>;
  albums: Array<{ id: string; title: string; artist: string; coverUrl?: string }>;
}

export async function searchItunes(term: string, limit = 50): Promise<Song[]> {
  const cacheKey = `search_${term.toLowerCase()}_${limit}`;
  const cached = l1Cache.get<Song[]>(cacheKey);
  if (cached) return cached;

  try {
    const res = await axios.get("https://itunes.apple.com/search", {
      params: {
        term,
        media: "music",
        entity: "song",
        limit,
      },
      timeout: 8000,
      headers: { "User-Agent": "Music/1.0" },
    });

    if (res.data?.results) {
      const normalized = res.data.results.map(normalizeItunesTrack);
      l1Cache.set(cacheKey, normalized, 300); // 5 min cache
      return normalized;
    }
  } catch (error) {
    console.error("iTunes search error:", error);
  }
  return [];
}

export async function getDbCategories() {
  const cached = l1Cache.get<any[]>("db_categories_all");
  if (cached) return cached;

  try {
    const list = await db.query.categories.findMany({
      orderBy: [asc(categories.order)],
    });
    if (list && list.length > 0) {
      l1Cache.set("db_categories_all", list, 600); // 10 minutes cache
      return list;
    }
  } catch (err) {
    console.error("Failed to load categories from database:", err);
  }
  return [];
}

export async function searchCatalog(term: string, limit = 60): Promise<SearchResult> {
  const cleanTerm = term ? term.trim().toLowerCase() : "";

  // Dynamic category matching from PostgreSQL database
  const dbCats = await getDbCategories();
  const matchedCategory = dbCats.find((c: any) => {
    const cName = (c.name || "").toLowerCase();
    return (
      cName === cleanTerm ||
      (cleanTerm === "opm" && cName.includes("original pilipino music")) ||
      (cleanTerm === "hip-hop" && cName.includes("hip-hop")) ||
      (cleanTerm === "hip hop" && cName.includes("hip-hop")) ||
      (cleanTerm === "hip hop/rap" && cName.includes("hip-hop")) ||
      (cleanTerm === "r&b/soul" && cName.includes("r&b")) ||
      (cleanTerm === "r&b" && cName.includes("r&b"))
    );
  });

  let songs: Song[] = [];

  if (matchedCategory) {
    // When searching a category or radio station, search for the entire genre's hits
    // WITHOUT cherry-picking or forcing a single artist!
    let genreTerm = `${matchedCategory.name} hits`;
    if (cleanTerm.includes("radio")) {
      genreTerm = "today top hits radio";
    } else if (cleanTerm === "opm" || matchedCategory.name.toLowerCase().includes("pilipino")) {
      genreTerm = "opm hits";
    } else if (cleanTerm.includes("hip-hop") || cleanTerm.includes("hip hop")) {
      genreTerm = "hip hop hits";
    } else if (cleanTerm.includes("r&b")) {
      genreTerm = "r&b hits";
    } else if (cleanTerm.includes("pop")) {
      genreTerm = "pop hits";
    }

    songs = await searchItunes(genreTerm, Math.max(60, limit));
  } else {
    // General search: fetch full tracklist from iTunes
    songs = await searchItunes(term, Math.max(60, limit));
  }

  const artistsMap = new Map<
    string,
    { id: string; name: string; imageUrl?: string; score: number }
  >();
  const seenAlbums = new Set<string>();
  const albums: SearchResult["albums"] = [];

  // Helper to test if artist name strictly matches or is a primary collaborator
  const isStrictArtistMatch = (artistField?: string, targetName?: string) => {
    if (!artistField || !targetName) return false;
    const a = artistField.toLowerCase();
    const t = targetName.toLowerCase();
    if (a === t) return true;
    const parts = a.split(/&|,|\bfeat\.?\b|\bwith\b/i).map((p) => p.trim());
    return parts.includes(t);
  };

  // 1. Direct artist match from iTunes musicArtist (when searching directly for an artist name)
  if (!matchedCategory && cleanTerm.length >= 2) {
    try {
      const artistRes = await axios.get("https://itunes.apple.com/search", {
        params: {
          term,
          media: "music",
          entity: "musicArtist",
          limit: 5,
        },
        timeout: 4000,
        headers: { "User-Agent": "Music/1.0" },
      });
      if (artistRes.data?.results) {
        for (const a of artistRes.data.results) {
          const aName = a.artistName?.trim();
          if (!aName) continue;
          const key = aName.toLowerCase();
          const isExactQuery = key === cleanTerm;

          if (isExactQuery) {
            // Find a song where this artist is strictly the performer to get official artwork
            const songByArtist = songs.find((s) => isStrictArtistMatch(s.artist, key));
            if (songByArtist) {
              artistsMap.set(key, {
                id: `art_${encodeURIComponent(key)}`,
                name: aName,
                imageUrl: songByArtist.coverUrl,
                score: 1000,
              });
            }
          }
        }
      }
    } catch {}
  }

  // 2. Artists extracted directly from songs (in order of song relevance & popularity)
  songs.forEach((s, idx) => {
    const aName = s.artist?.trim();
    if (aName) {
      const key = aName.toLowerCase();
      if (!artistsMap.has(key)) {
        const isExactMatch = key === cleanTerm;
        const startsWith = key.startsWith(cleanTerm);
        // Performers of top songs get high relevance score
        let score = Math.max(10, 500 - idx * 15);
        if (isExactMatch) score += 600;
        else if (startsWith) score += 200;

        artistsMap.set(key, {
          id: `art_${encodeURIComponent(key)}`,
          name: aName,
          imageUrl: s.coverUrl,
          score,
        });
      }
    }

    if (s.album && !seenAlbums.has(s.album.toLowerCase())) {
      seenAlbums.add(s.album.toLowerCase());
      albums.push({
        id: `alb_${encodeURIComponent(s.album.toLowerCase())}`,
        title: s.album,
        artist: s.artist,
        coverUrl: s.coverUrl,
      });
    }
  });

  // Sort artists by score
  const sortedArtists = Array.from(artistsMap.values()).sort((a, b) => b.score - a.score);

  // Deduplicate identical images across different artist names
  const seenCovers = new Set<string>();
  const artists: SearchResult["artists"] = [];
  for (const a of sortedArtists) {
    if (a.imageUrl && seenCovers.has(a.imageUrl)) {
      continue;
    }
    if (a.imageUrl) seenCovers.add(a.imageUrl);
    artists.push({
      id: a.id,
      name: a.name,
      imageUrl: a.imageUrl,
    });
  }

  // Dynamic Sync: Keep category card image synchronized with the #1 search result
  if (matchedCategory && songs.length > 0 && songs[0]?.coverUrl) {
    const topCover = songs[0].coverUrl;
    const topArtistName = artists[0]?.name || songs[0].artist;
    if (
      topCover &&
      (matchedCategory.coverUrl !== topCover || matchedCategory.topArtist !== topArtistName)
    ) {
      db.update(categories)
        .set({
          coverUrl: topCover,
          topArtist: topArtistName || matchedCategory.topArtist,
        })
        .where(eq(categories.id, matchedCategory.id))
        .catch((err) => console.error("Error auto-syncing category cover:", err));
      l1Cache.del("db_categories_all");
    }
  }

  return { songs, artists: artists.slice(0, 15), albums: albums.slice(0, 15) };
}

async function fetchItunesTopChartSongs(limit = 30): Promise<Song[]> {
  try {
    const res = await axios.get(`https://itunes.apple.com/us/rss/topsongs/limit=${limit}/json`, {
      timeout: 4500,
    });
    const entries = res.data?.feed?.entry || [];
    return entries.map((e: any, index: number) => {
      const rawCover = e["im:image"]?.[2]?.label || e["im:image"]?.[1]?.label || "";
      const coverUrl = rawCover.replace(/\/\d+x\d+bb\.(jpg|png)/, "/600x600bb.$1");
      const audioUrl =
        e.link?.find((l: any) => l.attributes?.type?.includes("audio"))?.attributes?.href || "";
      const id = e.id?.attributes?.["im:id"] || `chart_${index}`;
      const title = e["im:name"]?.label || "Unknown Track";
      const artist = e["im:artist"]?.label || "Unknown Artist";
      const album = e["im:collection"]?.["im:name"]?.label || "";
      const genre = e.category?.attributes?.label || "Pop";

      return {
        id,
        title,
        artist,
        album,
        coverUrl,
        audioUrl,
        duration: 30,
        genre,
        source: "itunes",
        providerId: id,
        playbackMode: "resolver" as const,
        availability: "full" as const,
        license: "",
        sourceUrl: "",
        lyrics: "",
      };
    });
  } catch (err) {
    console.warn("iTunes top songs chart fetch warning:", (err as any)?.message);
    return [];
  }
}

export async function getHomeFeed(refresh = false): Promise<any> {
  if (!refresh) {
    const cachedL1 = l1Cache.get("home_feed_full");
    if (cachedL1) return cachedL1;

    try {
      const dbFeed = await db.query.feedCache.findFirst({
        where: eq(feedCache.id, "home_feed_full"),
      });
      if (dbFeed?.mixes && (dbFeed.mixes as any).popular?.length > 0) {
        l1Cache.set("home_feed_full", dbFeed.mixes, 900);
        return dbFeed.mixes;
      }
    } catch {}
  }

  // 1. Fetch real top chart hits, pop hits, and top artists concurrently (zero hardcoded defaults)
  const [chartSongs, popSongs, newReleaseTracks, topArtistsList] = await Promise.all([
    fetchItunesTopChartSongs(30),
    searchItunes("pop hits", 20),
    searchItunes("new releases", 20),
    getTopArtists(),
  ]);

  const popular = chartSongs.length > 0 ? chartSongs.slice(0, 15) : popSongs.slice(0, 15);
  const recommended = popSongs.length > 0 ? popSongs : (chartSongs.slice(15) || []);
  const new_releases = newReleaseTracks.length > 0 ? newReleaseTracks : popular.slice(5);

  // 2. Generate home feed mixes based on active genres from PostgreSQL
  const activeGenres = await db.query.genres.findMany({
    where: eq(genres.active, true),
    orderBy: [asc(genres.order)],
  });

  const mixes: Array<{
    id: string;
    title: string;
    genre: string;
    description: string;
    cover: string;
    songs: Song[];
  }> = [];

  for (const g of activeGenres.slice(0, 8)) {
    const tracks = await searchItunes(`${g.name} hits`, 14);
    if (tracks.length > 0) {
      const topCover = tracks[0]?.coverUrl;
      mixes.push({
        id: `mix_${g.slug}`,
        title: `${g.name} Mix`,
        genre: g.name,
        description: g.description || `${g.name} chart-toppers & essentials`,
        cover: topCover || g.coverUrl || "",
        songs: tracks,
      });

      // Keep genre table cover dynamically synchronized with the top hit
      if (topCover && g.coverUrl !== topCover) {
        db.update(genres)
          .set({ coverUrl: topCover })
          .where(eq(genres.id, g.id))
          .catch(() => {});
      }
    }
  }

  const result = {
    popular,
    recommended,
    new_releases,
    mixes,
    top_artists: topArtistsList,
  };

  // Update DB cache and L1
  try {
    await db
      .insert(feedCache)
      .values({
        id: "home_feed_full",
        mixes: result,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: feedCache.id,
        set: { mixes: result, updatedAt: new Date() },
      });
  } catch {}

  l1Cache.set("home_feed_full", result, 900);
  return result;
}

export async function getTopArtists(): Promise<any[]> {
  const cached = l1Cache.get<any[]>("top_artists");
  if (cached) return cached;

  try {
    const dbTop = await db.query.topArtistsCache.findFirst({
      where: eq(topArtistsCache.id, "top_artists"),
    });
    if (dbTop?.artists && Array.isArray(dbTop.artists) && dbTop.artists.length > 0) {
      l1Cache.set("top_artists", dbTop.artists as any[], 1800);
      return dbTop.artists as any[];
    }
    // Dynamic live fallback: query top hits from iTunes if DB cache is not populated yet
    const itunesRes = await axios.get("https://itunes.apple.com/search", {
      params: { term: "top hits", media: "music", entity: "song", limit: 30 },
      timeout: 4000,
    });
    const songs = itunesRes.data?.results || [];
    const seen = new Set<string>();
    const liveArtists: any[] = [];
    for (const s of songs) {
      if (s.artistName && !seen.has(s.artistName.toLowerCase())) {
        seen.add(s.artistName.toLowerCase());
        liveArtists.push({
          name: s.artistName,
          image: (s.artworkUrl100 || "").replace("100x100bb.jpg", "600x600bb.jpg"),
          genre: s.primaryGenreName || "Music",
        });
        if (liveArtists.length >= 10) break;
      }
    }
    if (liveArtists.length > 0) {
      l1Cache.set("top_artists", liveArtists, 1800);
      return liveArtists;
    }
  } catch (err) {
    console.error("Error fetching top artists:", err);
  }

  return [];
}

export async function getArtistDetails(name: string): Promise<any> {
  const songs = await searchItunes(name, 100);
  return {
    name,
    bio: `${name} is one of the featured and trending artists on Auravibe.`,
    image: songs[0]?.coverUrl || "",
    topTracks: songs,
    albums: [],
  };
}
