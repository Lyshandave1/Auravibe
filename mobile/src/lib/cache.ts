import AsyncStorage from "@react-native-async-storage/async-storage";

const PREFIX = "av_cache_v1_";
const MAX_MEM_ENTRIES = 200;
const memCache = new Map<string, any>();

function setMemBounded(key: string, value: any) {
  if (!memCache.has(key) && memCache.size >= MAX_MEM_ENTRIES) {
    const oldestKey = memCache.keys().next().value;
    if (oldestKey !== undefined) memCache.delete(oldestKey);
  }
  memCache.set(key, value);
}

/** Synchronous 0ms RAM read */
export function getMemCache<T>(key: string): T | null {
  return memCache.has(key) ? (memCache.get(key) as T) : null;
}

/** Persistent disk + RAM read */
export async function readCache<T>(key: string): Promise<T | null> {
  if (memCache.has(key)) return memCache.get(key) as T;
  try {
    const raw = await AsyncStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as T;
    setMemBounded(key, parsed);
    return parsed;
  } catch {
    return null;
  }
}

/** Write to RAM (sync) and AsyncStorage (async background) */
export function writeCache<T>(key: string, value: T): void {
  setMemBounded(key, value);
  AsyncStorage.setItem(PREFIX + key, JSON.stringify(value)).catch(() => {});
}

/** Clear user-scoped cached entries (privacy/security on logout & account switch) */
export async function clearUserCache(): Promise<void> {
  for (const key of Array.from(memCache.keys())) {
    if (key.startsWith("u_")) memCache.delete(key);
  }
  try {
    const allKeys = await AsyncStorage.getAllKeys();
    const userKeys = allKeys.filter((k) => k.startsWith(`${PREFIX}u_`));
    if (userKeys.length > 0) {
      await AsyncStorage.multiRemove(userKeys);
    }
  } catch {}
}
