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
