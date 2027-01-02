import "dotenv/config";
import fs from "node:fs";
import { ilike, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { lyricsCache } from "../db/schema.js";
import type { SyncedLyricLine } from "../types.js";

function parseSimpleLrc(raw: string): SyncedLyricLine[] {
  const lines: SyncedLyricLine[] = [];
  const tagRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  for (const row of raw.split(/\r?\n/)) {
    const trimmed = row.trim();
    if (!trimmed) continue;
    const times: number[] = [];
    let match: RegExpExecArray | null;
    tagRegex.lastIndex = 0;
    while ((match = tagRegex.exec(trimmed)) !== null) {
      const min = parseInt(match[1], 10);
      const sec = parseInt(match[2], 10);
      const frac = match[3]
        ? match[3].length === 1
          ? parseInt(match[3], 10) * 100
          : match[3].length === 2
            ? parseInt(match[3], 10) * 10
            : parseInt(match[3], 10)
        : 0;
      times.push(Math.max(0, Math.round((min * 60 + sec + frac / 1000) * 100) / 100));
    }
    if (times.length === 0) continue;
    const text = trimmed.replace(tagRegex, "").trim();
    if (!text) continue;
    for (const time of times) {
      lines.push({ time, text });
    }
  }
  lines.sort((a, b) => a.time - b.time);
  return lines;
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);

  if (!cmd || cmd === "help" || cmd === "--help") {
    console.log("Usage:");
    console.log('  npx tsx src/scripts/lyrics-cache.ts list [query]');
    console.log('  npx tsx src/scripts/lyrics-cache.ts audit');
    console.log('  npx tsx src/scripts/lyrics-cache.ts clear <query>');
    console.log('  npx tsx src/scripts/lyrics-cache.ts shift <query> <seconds>');
    console.log('  npx tsx src/scripts/lyrics-cache.ts set <title> <artist> <lrcPath> [durationSec]');
    process.exit(0);
  }

  if (cmd === "audit") {
    const rows = await db.select().from(lyricsCache);
    console.log(`TOTAL_CACHED=${rows.length}`);
    const flagged: string[] = [];
    for (const r of rows) {
      const synced = Array.isArray(r.synced) ? (r.synced as SyncedLyricLine[]) : [];
      const parts = r.key.split("|");
      const keyDur = Number(parts[2] || 0);
      const first = synced[0];
      const last = synced[synced.length - 1];
      const lrcDur = Number((first as any)?.lrcDuration || 0);
      const firstT = Number((first as any)?.t ?? first?.time ?? 0);
      const lastT = Number((last as any)?.t ?? last?.time ?? 0);
      const issues: string[] = [];
      if (synced.length === 0) {
        issues.push("plain-only");
      } else {
        if (keyDur > 60 && lrcDur > 60 && Math.abs(keyDur - lrcDur) >= 5) {
          issues.push(`durDiff=${Math.round(lrcDur - keyDur)}s`);
        }
        if (keyDur > 60 && lastT > keyDur + 5) {
          issues.push(`overflow=+${Math.round(lastT - keyDur)}s`);
        }
        if (keyDur > 120 && synced.length < 12) {
          issues.push(`short=${synced.length}lines`);
        }
        if (keyDur > 120 && lastT < keyDur - 55) {
          issues.push(`endsEarly=-${Math.round(keyDur - lastT)}s`);
        }
      }
      if (issues.length > 0) {
        flagged.push(
          `${r.key} | ${issues.join(", ")} | lines=${synced.length} first=${Math.round(firstT)}s last=${Math.round(lastT)}s`
        );
      }
    }
    console.log(`FLAGGED_COUNT=${flagged.length}`);
    for (const line of flagged.slice(0, 30)) {
      console.log(`  ${line}`);
    }
    process.exit(0);
  }

  if (cmd === "list") {
    const q = args[0] || "";
    const rows = q
      ? await db.select().from(lyricsCache).where(ilike(lyricsCache.key, `%${q}%`)).limit(20)
      : await db.select().from(lyricsCache).limit(20);
    if (rows.length === 0) {
      console.log("No matching lyrics_cache entries found.");
      process.exit(0);
    }
    for (const row of rows) {
      const synced = Array.isArray(row.synced) ? (row.synced as SyncedLyricLine[]) : [];
      const first = synced[0];
      const firstSec = first ? Number((first as any).t ?? first.time ?? 0) : 0;
      console.log(
        `${row.key} | lines=${synced.length} | first=${first ? `${firstSec}s "${first.text}"` : "plain-only"}`
      );
    }
    process.exit(0);
  }

  if (cmd === "clear") {
    const q = args[0];
    if (!q) {
      console.error("Missing <query>. Example: npx tsx src/scripts/lyrics-cache.ts clear \"Patient Zero\"");
      process.exit(1);
    }
    const deleted = await db
      .delete(lyricsCache)
      .where(ilike(lyricsCache.key, `%${q}%`))
      .returning({ key: lyricsCache.key });
    console.log(`Deleted ${deleted.length} lyrics_cache entr${deleted.length === 1 ? "y" : "ies"}:`);
    for (const d of deleted) console.log(`  - ${d.key}`);
    process.exit(0);
  }

  if (cmd === "shift") {
    const [q, secStr] = args;
    const delta = Number(secStr);
    if (!q || Number.isNaN(delta)) {
      console.error('Usage: npx tsx src/scripts/lyrics-cache.ts shift "<query>" <seconds>');
      process.exit(1);
    }
    const rows = await db.select().from(lyricsCache).where(ilike(lyricsCache.key, `%${q}%`)).limit(10);
    if (rows.length === 0) {
      console.log("No matching lyrics_cache entries found.");
      process.exit(0);
    }
    const expireAt = new Date(Date.now() + 3650 * 24 * 60 * 60 * 1000);
    for (const row of rows) {
      const synced = Array.isArray(row.synced) ? (row.synced as SyncedLyricLine[]) : [];
      if (synced.length === 0) continue;
      const shifted = synced.map((line) => {
        const base = Number((line as any).t ?? line.time ?? 0);
        const nextT = Math.max(0, Math.round((base + delta) * 100) / 100);
        const nextEnd =
          typeof line.endTime === "number"
            ? Math.max(0, Math.round((line.endTime + delta) * 100) / 100)
            : undefined;
        const nextWords = Array.isArray(line.words)
          ? line.words.map((w) => ({
              ...w,
              time: Math.max(0, Math.round((Number(w.time || 0) + delta) * 100) / 100),
              ...(typeof w.endTime === "number"
                ? { endTime: Math.max(0, Math.round((w.endTime + delta) * 100) / 100) }
                : {}),
            }))
          : undefined;
        return {
          ...line,
          time: nextT,
          ...(nextEnd !== undefined ? { endTime: nextEnd } : {}),
          ...(nextWords !== undefined ? { words: nextWords } : {}),
        };
      });
      await db
        .update(lyricsCache)
        .set({ synced: shifted, expireAt })
        .where(eq(lyricsCache.key, row.key));
      console.log(`Shifted ${row.key} by ${delta >= 0 ? "+" : ""}${delta}s (first=${shifted[0].time}s)`);
    }
    process.exit(0);
  }

  if (cmd === "set") {
    const [title, artist, lrcPath, durStr] = args;
    if (!title || !artist || !lrcPath) {
      console.error('Usage: npx tsx src/scripts/lyrics-cache.ts set "<title>" "<artist>" <lrcPath> [durationSec]');
      process.exit(1);
    }
    if (!fs.existsSync(lrcPath)) {
      console.error(`LRC file not found: ${lrcPath}`);
      process.exit(1);
    }
    const raw = fs.readFileSync(lrcPath, "utf8");
    const synced = parseSimpleLrc(raw);
    if (synced.length === 0) {
      console.error("No valid [mm:ss.xx] synced lines found in LRC file.");
      process.exit(1);
    }
    const durBucket = durStr ? Math.round(Number(durStr)) : 0;
    if (durBucket > 0) {
      (synced[0] as any).lrcDuration = durBucket;
    }
    const tvTag = /\btaylors?\s+version\b/i.test(title) ? "|tv" : "";
    const overrideKey = `v9:override:${artist}|${title}${tvTag}`.toLowerCase().trim();
    const stalePattern = `v9:${artist}|${title}|%`.toLowerCase().trim();
    const plain = synced.map((l) => l.text).join("\n");
    const expireAt = new Date(Date.now() + 3650 * 24 * 60 * 60 * 1000);

    // Clear any stale duration-bucketed cache rows for this song so no old LRC can linger
    const removedStale = await db
      .delete(lyricsCache)
      .where(ilike(lyricsCache.key, stalePattern))
      .returning({ key: lyricsCache.key });

    await db
      .insert(lyricsCache)
      .values({ key: overrideKey, synced, plain, found: true, expireAt })
      .onConflictDoUpdate({
        target: lyricsCache.key,
        set: { synced, plain, found: true, expireAt },
      });

    console.log(
      `Saved authoritative override: ${overrideKey} (${synced.length} lines, first=${synced[0].time}s, cleared ${removedStale.length} stale bucket(s))`
    );
    process.exit(0);
  }

  console.error(`Unknown command: ${cmd}`);
  process.exit(1);
}

main().catch((err) => {
  console.error("lyrics-cache error:", err?.message || err);
  process.exit(1);
});
