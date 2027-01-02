import { api, getActiveRegionCode } from "@/lib/api";
import { Song } from "@/types/api";

export interface ArtistEntry {
  name: string;
  coverUrl: string;
  genre: string;
  sampleSong?: Song | null;
  score: number;
  rank?: number;
  listeners?: string;
  monthlyListeners?: number;
}

export interface ArtistProfileData {
  name: string;
  coverUrl: string;
  genre: string;
  nb_fan?: number;
  isOfficialPortrait?: boolean;
  related_artists?: Array<{ name: string; coverUrl?: string }>;
  musicbrainz?: {
    country?: string;
    tags?: string[];
  };
}

export interface CachedArtistEntry {
  songs: Song[];
  artistInfo: ArtistProfileData;
}

const fullArtistCache = new Map<string, CachedArtistEntry>();
const previewArtistStore = new Map<string, Partial<ArtistProfileData>>();
const officialPortraitStore = new Map<string, string>();
const inFlightPrefetches = new Map<string, Promise<CachedArtistEntry | null>>();

let portraitsHydratedForRegion = "";

function ensurePortraitsHydrated(): void {
  const cc = getActiveRegionCode();
  if (portraitsHydratedForRegion === cc) return;
  portraitsHydratedForRegion = cc;
  try {
    localStorage.removeItem("av_artist_covers_cache");
    localStorage.removeItem(`av_official_artist_portraits_v5_${cc}`);
    const raw = localStorage.getItem(`av_official_artist_portraits_v6_${cc}`);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, string>;
      for (const [k, v] of Object.entries(parsed)) {
        if (v && typeof v === "string") {
          officialPortraitStore.set(k, v);
        }
      }
    }
  } catch {}
}

function persistOfficialPortraits(): void {
  const cc = getActiveRegionCode();
  const prefix = `v9_${cc}_`;
  const dump: Record<string, string> = {};
  officialPortraitStore.forEach((v, k) => {
    if (k.startsWith(prefix) && v) {
      dump[k] = v;
    }
  });
  try {
    localStorage.setItem(`av_official_artist_portraits_v6_${cc}`, JSON.stringify(dump));
  } catch {}
}

export function extractPrimaryArtistNameClient(artistField?: string): string {
  if (!artistField) return "";
  const raw = artistField.trim();
  if (/^\S+&\S+$/.test(raw)) return raw;
  const parts = raw
    .split(/,\s*|\s+(?:&|\/|\+|\bfeat\b\.?|\bfeaturing\b|\bft\b\.?|\bwith\b|\bx\b|\band\b)\s+/i)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts[0] || raw;
}

export function formatMonthlyListeners(num?: number): string {
  if (!num || isNaN(num) || num <= 0) return "";
  if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M listeners`;
  if (num >= 1000) return `${Math.round(num / 1000)}K listeners`;
  return `${num} listeners`;
}

const getArtistKey = (name?: string): string => {
  const primary = extractPrimaryArtistNameClient(name);
  const base = (primary || name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[\s\-_.,!?'"()[\]{}:;/\\~`@#$%^&*+=<>|’‘“”]/g, "");
  return base ? `v9_${getActiveRegionCode()}_${base}` : "";
};

export function getOfficialArtistPortrait(name?: string): string {
  ensurePortraitsHydrated();
  const key = getArtistKey(name);
  if (!key) return "";
  return officialPortraitStore.get(key) || fullArtistCache.get(key)?.artistInfo?.coverUrl || "";
}

export function setOfficialArtistPortrait(name?: string, url?: string): void {
  if (!name || !url || url.startsWith("data:")) return;
  ensurePortraitsHydrated();
  const key = getArtistKey(name);
  if (!key) return;
  officialPortraitStore.set(key, url);
}

export async function fetchOfficialArtistPortraits(
  names: string[]
): Promise<Record<string, string>> {
  ensurePortraitsHydrated();
  const cleanNames = Array.from(
    new Set(
      (names || [])
        .map((n) => extractPrimaryArtistNameClient(n))
        .filter((n) => n.length >= 1)
    )
  );
  const out: Record<string, string> = {};
  const missing: string[] = [];

  for (const n of cleanNames) {
    const cached = getOfficialArtistPortrait(n);
    if (cached) {
      out[n.toLowerCase()] = cached;
    } else {
      missing.push(n);
    }
  }

  if (missing.length === 0) return out;

  for (let i = 0; i < missing.length; i += 25) {
    const chunk = missing.slice(i, i + 25);
    try {
      const res = await api.get("/music/artists/portraits", {
        params: { names: chunk.join(",") },
      });
      const data = (res.data || {}) as Record<string, string>;
      for (const n of chunk) {
        const resolved = data[n] || data[n.toLowerCase()] || "";
        if (resolved) {
          setOfficialArtistPortrait(n, resolved);
          out[n.toLowerCase()] = resolved;
          seedArtistPreview({ name: n, coverUrl: resolved }, true);
        }
      }
    } catch {}
  }

  persistOfficialPortraits();
  return out;
}

export function seedArtistPreview(artist: any, isOfficial = false): void {
  if (!artist?.name) return;
  ensurePortraitsHydrated();
  const key = getArtistKey(artist.name);
  if (!key) return;
  const prev = previewArtistStore.get(key) || {};
  const rawCover =
    artist.coverUrl || artist.image || artist.imageUrl || artist.picture || artist.avatar || "";
  const validCover =
    rawCover && !rawCover.startsWith("data:") && !rawCover.includes("unsplash.com")
      ? rawCover
      : "";

  if (isOfficial && validCover) {
    officialPortraitStore.set(key, validCover);
  }

  const official = officialPortraitStore.get(key) || "";
  const chosenCover = official || (prev.isOfficialPortrait ? prev.coverUrl : validCover) || prev.coverUrl || "";
  const fans = artist.monthlyListeners || artist.nb_fan || prev.nb_fan || 0;

  previewArtistStore.set(key, {
    name: artist.name || prev.name,
    coverUrl: chosenCover,
    genre: artist.genre || prev.genre || "",
    nb_fan: fans > 0 ? fans : undefined,
    isOfficialPortrait: Boolean(official || isOfficial || prev.isOfficialPortrait),
  });
}

export function seedManyArtistPreviews(artists: any[] = [], isOfficial = true): void {
  if (!Array.isArray(artists)) return;
  artists.forEach((a) => seedArtistPreview(a, isOfficial));
  if (isOfficial && artists.length > 0) persistOfficialPortraits();
}

export function getArtistPreview(name: string): Partial<ArtistProfileData> | null {
  ensurePortraitsHydrated();
  const key = getArtistKey(name);
  if (!key) return null;
  const prev = previewArtistStore.get(key);
  const official = officialPortraitStore.get(key);
  if (official) {
    return { ...(prev || { name }), coverUrl: official, isOfficialPortrait: true };
  }
  return prev || null;
}

export function getCachedArtistProfile(name: string): CachedArtistEntry | null {
  const key = getArtistKey(name);
  if (!key) return null;
  const hit = fullArtistCache.get(key);
  if (hit && hit.songs?.length > 0) return hit;
  try {
    const raw = sessionStorage.getItem(`av_artist_prof_v12_${key}`);
    if (raw) {
      const parsed = JSON.parse(raw) as CachedArtistEntry;
      if (parsed && Array.isArray(parsed.songs) && parsed.songs.length > 0) {
        fullArtistCache.set(key, parsed);
        return parsed;
      }
    }
  } catch {}
  return null;
}

export function fetchAndCacheArtistProfile(artistName: string): Promise<CachedArtistEntry | null> {
  const clean = (artistName || "").trim();
  if (!clean) return Promise.resolve(null);
  const key = getArtistKey(clean);

  const cached = getCachedArtistProfile(clean);
  if (cached) return Promise.resolve(cached);

  const active = inFlightPrefetches.get(key);
  if (active) return active;

  const req = api
    .get(`/music/artist/${encodeURIComponent(clean)}`)
    .then((res) => {
      const data = res.data;
      if (!data) return null;
      const tracks: Song[] = Array.isArray(data.topTracks) ? data.topTracks : [];
      const resolvedCover = (data.coverUrl || data.image || tracks[0]?.coverUrl || "").replace(
        /\/\d+x\d+bb\./,
        "/600x600bb."
      );
      const info: ArtistProfileData = {
        name: data.name || clean,
        coverUrl: resolvedCover,
        genre: data.genre || tracks[0]?.genre || "",
        nb_fan: data.nb_fan || data.monthlyListeners || 0,
        isOfficialPortrait: true,
        related_artists: data.related_artists || [],
        musicbrainz: data.musicbrainz || {},
      };
      const entry: CachedArtistEntry = { songs: tracks, artistInfo: info };
      if (tracks.length > 0) {
        fullArtistCache.set(key, entry);
        try {
          sessionStorage.setItem(`av_artist_prof_v12_${key}`, JSON.stringify(entry));
        } catch {}
      }
      if (resolvedCover) {
        setOfficialArtistPortrait(info.name, resolvedCover);
        setOfficialArtistPortrait(clean, resolvedCover);
        persistOfficialPortraits();
      }
      seedArtistPreview(
        {
          name: info.name,
          coverUrl: info.coverUrl,
          genre: info.genre,
          monthlyListeners: info.nb_fan,
        },
        true
      );
      return entry;
    })
    .catch(() => null)
    .finally(() => {
      inFlightPrefetches.delete(key);
    });

  inFlightPrefetches.set(key, req);
  return req;
}

export function prefetchArtistProfile(artistName?: string, previewMeta?: any): void {
  if (!artistName) return;
  if (previewMeta) seedArtistPreview({ ...previewMeta, name: previewMeta.name || artistName }, false);
  if (!getCachedArtistProfile(artistName)) void fetchAndCacheArtistProfile(artistName);
}

export function extractSystemTopArtists(
  backendArtists: any[] = [],
  _history: any[] = [],
  _favorites: any[] = [],
  feed: any = null
): ArtistEntry[] {
  const source =
    Array.isArray(backendArtists) && backendArtists.length > 0
      ? backendArtists
      : Array.isArray(feed?.top_artists)
        ? feed.top_artists
        : [];

  return source.map((art: any, idx: number) => {
    const name = art.name || "";
    const official = getOfficialArtistPortrait(name);
    const cover = official || art.coverUrl || art.image || "";
    if (cover) setOfficialArtistPortrait(name, cover);
    const listeners =
      art.listenersFormatted || art.listeners || formatMonthlyListeners(art.monthlyListeners);
    return {
      name,
      coverUrl: cover,
      genre: art.genre || "",
      score: Math.max(1, 100 - idx),
      rank: art.rank || idx + 1,
      listeners,
      monthlyListeners: art.monthlyListeners || 0,
      sampleSong: art.sampleSong || null,
    };
  });
}
