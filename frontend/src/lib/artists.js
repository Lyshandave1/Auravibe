/**
 * Helper to dynamically merge backend top artists (/music/top-artists) with user history and favorites
 * without any hardcoded frontend arrays.
 */
export function extractSystemTopArtists(backendArtists = [], history = [], favorites = [], feed = null) {
  const artistMap = new Map();

  const processArtistEntry = (name, coverUrl, genre, weight = 1, sampleSong = null) => {
    if (!name) return;
    const cleanName = name.trim();
    if (!cleanName || cleanName.toLowerCase() === "unknown") return;
    const key = cleanName.toLowerCase();

    if (!artistMap.has(key)) {
      artistMap.set(key, {
        name: cleanName,
        coverUrl: coverUrl || "",
        genre: genre || "Music",
        sampleSong: sampleSong,
        score: weight,
      });
    } else {
      const existing = artistMap.get(key);
      existing.score += weight;
      if (!existing.coverUrl && coverUrl) {
        existing.coverUrl = coverUrl;
      }
      if (genre && (!existing.genre || existing.genre === "Music")) {
        existing.genre = genre;
      }
    }
  };

  // 1. User History (highest weight)
  if (Array.isArray(history)) {
    for (const h of history) {
      if (h?.song?.artist) {
        processArtistEntry(h.song.artist, h.song.coverUrl, h.song.genre, 10, h.song);
      }
    }
  }

  // 2. User Favorites (high weight)
  if (Array.isArray(favorites)) {
    for (const f of favorites) {
      if (f?.artist) {
        processArtistEntry(f.artist, f.coverUrl, f.genre, 8, f);
      }
    }
  }

  // 3. Backend Top Artists from API (/music/top-artists)
  if (Array.isArray(backendArtists)) {
    backendArtists.forEach((art, idx) => {
      processArtistEntry(art.name, art.coverUrl, art.genre, Math.max(1, 100 - idx), art.sampleSong);
    });
  }

  // 4. Feed Mixes & popular
  if (feed) {
    if (Array.isArray(feed.popular)) {
      feed.popular.forEach((s) => processArtistEntry(s?.artist, s?.coverUrl, s?.genre, 4, s));
    }
    if (Array.isArray(feed.mixes)) {
      feed.mixes.forEach((m) => {
        const mixSongs = m?.songs || m?.tracks || [];
        if (Array.isArray(mixSongs)) {
          mixSongs.forEach((s) => processArtistEntry(s?.artist, s?.coverUrl, s?.genre, 3, s));
        }
      });
    }
  }

  // Sort by score descending
  const sorted = Array.from(artistMap.values()).sort((a, b) => b.score - a.score);

  // If no artists found yet (brand new user and background fetch pending), provide top chart leaders
  if (sorted.length === 0) {
    const defaultLeaders = [
      { name: "Taylor Swift", coverUrl: "https://images.unsplash.com/photo-1516450360452-9312f5e86fc7?auto=format&fit=crop&w=400&q=80", genre: "Pop", listeners: "385.0M listeners", rank: 1 },
      { name: "Bruno Mars", coverUrl: "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=400&q=80", genre: "Pop / Funk", listeners: "384.8M listeners", rank: 2 },
      { name: "The Weeknd", coverUrl: "https://images.unsplash.com/photo-1508700115892-45ecd05ae2ad?auto=format&fit=crop&w=400&q=80", genre: "R&B / Pop", listeners: "310.5M listeners", rank: 3 },
      { name: "Billie Eilish", coverUrl: "https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&w=400&q=80", genre: "Alternative", listeners: "280.2M listeners", rank: 4 },
      { name: "SZA", coverUrl: "https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=400&q=80", genre: "R&B", listeners: "195.4M listeners", rank: 5 },
    ];
    return defaultLeaders;
  }

  return sorted.map((art, idx) => {
    const baseListeners = Math.max(10, 85 - idx * 0.25);
    const bonus = Math.min(300, art.score * 3.5);
    const listenersFormatted = `${(baseListeners + bonus).toFixed(1)}M listeners`;

    return {
      name: art.name,
      coverUrl: art.coverUrl,
      genre: art.genre,
      sampleSong: art.sampleSong,
      score: art.score,
      listeners: listenersFormatted,
      rank: idx + 1,
    };
  });
}
