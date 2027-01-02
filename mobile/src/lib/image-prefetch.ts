import { Image } from "expo-image";
import { ImageSizeTier, resolveUrl } from "./api";

const prefetchedUrls = new Set<string>();
const MAX_TRACKED_URLS = 400;

/**
 * Politely warms expo-image's native memory + disk cache in small waves AFTER
 * visible on-screen images have priority on Android Glide's 4-connection pool.
 */
export function prefetchImages(
  rawUrls: Array<string | null | undefined>,
  maxCount = 18,
  tier: ImageSizeTier = "card"
): void {
  const batch: string[] = [];
  for (const raw of rawUrls) {
    if (batch.length >= maxCount) break;
    const uri = resolveUrl(raw, tier);
    if (!uri || prefetchedUrls.has(uri)) continue;
    prefetchedUrls.add(uri);
    batch.push(uri);
    if (prefetchedUrls.size > MAX_TRACKED_URLS) {
      const oldest = prefetchedUrls.values().next().value;
      if (oldest) prefetchedUrls.delete(oldest);
    }
  }
  if (batch.length === 0) return;

  // Yield 350ms so visible on-screen images win Glide's network pool first,
  // then prefetch in tiny 6-image waves so we never clog Android's HTTP queue.
  const WAVE_SIZE = 6;
  for (let i = 0; i < batch.length; i += WAVE_SIZE) {
    const wave = batch.slice(i, i + WAVE_SIZE);
    const delay = 350 + Math.floor(i / WAVE_SIZE) * 180;
    setTimeout(() => {
      Image.prefetch(wave, "memory-disk").catch(() => {});
    }, delay);
  }
}
