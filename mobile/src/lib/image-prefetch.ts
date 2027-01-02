import { Image } from "expo-image";
import { resolveUrl } from "./api";

const prefetchedUrls = new Set<string>();
const MAX_TRACKED_URLS = 400;

/**
 * Warms expo-image's native memory + disk cache (Glide on Android / SDWebImage on iOS)
 * so album art, artist portraits, and category banners paint in 0ms on first scroll or tab switch.
 */
export function prefetchImages(
  rawUrls: Array<string | null | undefined>,
  maxCount = 24
): void {
  const batch: string[] = [];
  for (const raw of rawUrls) {
    if (batch.length >= maxCount) break;
    const uri = resolveUrl(raw);
    if (!uri || prefetchedUrls.has(uri)) continue;
    prefetchedUrls.add(uri);
    batch.push(uri);
    if (prefetchedUrls.size > MAX_TRACKED_URLS) {
      const oldest = prefetchedUrls.values().next().value;
      if (oldest) prefetchedUrls.delete(oldest);
    }
  }
  if (batch.length > 0) {
    Image.prefetch(batch, "memory-disk").catch(() => {});
  }
}
