import axios from "axios";
import { db } from "../db/index.js";
import { youtubeCache } from "../db/schema.js";
import { eq, sql } from "drizzle-orm";

function parseDurationText(text = ""): number {
  if (!text) return 0;
  const parts = text.split(":").map((p) => parseInt(p, 10));
  if (parts.some(isNaN)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

interface VideoCandidate {
  videoId: string;
  title: string;
  channel: string;
  snippet: string;
  durationSec: number;
  score: number;
}

function normalizeAlnum(str = ""): string {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9\u00C0-\u024F\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const YT_VERSION_KEYWORDS = [
  "stripped",
  "remix",
  "acoustic",
  "unplugged",
  "live",
  "sped up",
  "slowed",
  "instrumental",
  "karaoke",
  "minus one",
  "backing track",
  "extended",
  "nightcore",
  "reverb",
  "8d",
  "432hz",
  "acapella",
  "a cappella",
  "vocals only",
  "mr removed",
  "reimagined",
  "cover",
];

const KARAOKE_CLONE_PATTERNS =
  /\b(made popular by|originally performed by|as made famous by|in the style of|tribute to|party tyme|karaocraze|sing king|zoom karaoke|funbox|kb arrangements|funky groove|soul version|wedding processional|ringtone|parody|reaction|teaser|trailer)\b/i;

const canonicalDurationMemory = new Map<string, number>();
let legacyCachePurged = false;

export async function resolveCanonicalTrackDuration(
  title: string,
  artist: string,
  rawDuration = 0
): Promise<number> {
  const rounded = Math.round(rawDuration || 0);
  if (rounded > 45) return rounded;
  if (rounded > 0 && /\b(intro|interlude|outro|skit|short|jingle)\b/i.test(title)) {
    return rounded;
  }

  const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]/g, "").trim() || title;
  const cleanArtist = artist.replace(/\s*(&|feat\.?|ft\.?|with|,|x).*$/i, "").trim() || artist;
  const memKey = `${cleanArtist}|${cleanTitle}`.toLowerCase();
  if (canonicalDurationMemory.has(memKey)) {
    return canonicalDurationMemory.get(memKey)!;
  }

  try {
    const res = await axios.get("https://itunes.apple.com/search", {
      params: {
        term: `${cleanArtist} ${cleanTitle}`,
        country: "PH",
        media: "music",
        entity: "song",
        limit: 6,
      },
      timeout: 2800,
    });
    const results: any[] = res.data?.results || [];
    const normT = normalizeAlnum(cleanTitle);
    const normA = normalizeAlnum(cleanArtist);
    for (const item of results) {
      const iTitle = normalizeAlnum(String(item.trackName || ""));
      const iArtist = normalizeAlnum(String(item.artistName || ""));
      const durSec = item.trackTimeMillis ? Math.round(Number(item.trackTimeMillis) / 1000) : 0;
      if (
        durSec > 45 &&
        (iTitle === normT || iTitle.includes(normT)) &&
        (iArtist.includes(normA) || normA.includes(iArtist))
      ) {
        canonicalDurationMemory.set(memKey, durSec);
        return durSec;
      }
    }
  } catch {}

  return 0;
}

function hasKeywordInText(text: string, kw: string): boolean {
  const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`, "i").test(text);
}

function scoreCandidate(
  c: { videoId: string; title: string; channel: string; snippet: string; durationSec: number },
  cleanTitle: string,
  cleanArtist: string,
  expectedDuration = 0,
  rawRequestedTitle = ""
): number {
  let score = 0;
  const lowerTitle = (c.title || "").toLowerCase();
  const lowerChannel = (c.channel || "").toLowerCase();
  const lowerSnippet = (c.snippet || "").toLowerCase();
  const lowerReqTitle = (rawRequestedTitle || cleanTitle).toLowerCase();

  const normTitle = normalizeAlnum(c.title);
  const normTargetTitle = normalizeAlnum(cleanTitle);
  const normArtist = normalizeAlnum(cleanArtist);
  const normChannel = normalizeAlnum(c.channel);
  const normSnippet = normalizeAlnum(c.snippet);

  // 0. Universal Hard-Disqualifier for Karaoke, Tribute, Clone, and Altered Audio
  if (
    !KARAOKE_CLONE_PATTERNS.test(lowerReqTitle) &&
    (KARAOKE_CLONE_PATTERNS.test(lowerTitle) ||
      KARAOKE_CLONE_PATTERNS.test(lowerChannel) ||
      KARAOKE_CLONE_PATTERNS.test(lowerSnippet))
  ) {
    return -9999;
  }

  // Hard-disqualify unrequested Live / Cozy Cove / Wish Bus performances
  if (
    !/\b(live|concert|cozy cove|wish)\b/i.test(lowerReqTitle) &&
    (/\b(live|concert|cozy cove|wish 107|wish bus|letters and music)\b/i.test(lowerTitle) ||
      /\blive\s+(at|in|from|performance|session|version)\b/i.test(lowerSnippet))
  ) {
    return -9999;
  }

  // Hard-disqualify unrequested Instrumental, Karaoke, Acoustic, Remix, Stripped, Sped Up, Slowed, Cover, etc.
  // Checks title, channel, AND full snippet (catches "Kahit Kunwari INSTRUMENTAL" even without parentheses!)
  for (const kw of YT_VERSION_KEYWORDS) {
    const reqHas = hasKeywordInText(lowerReqTitle, kw);
    const titleOrChanHas = hasKeywordInText(lowerTitle, kw) || hasKeywordInText(lowerChannel, kw);
    const snippetHas =
      kw === "live"
        ? /\(\s*live\b|\blive\s+version\b/i.test(lowerSnippet)
        : hasKeywordInText(lowerSnippet, kw);
    const candHas = titleOrChanHas || snippetHas;

    if (reqHas && candHas) {
      score += 140;
    } else if (!reqHas && candHas) {
      return -9999; // Hard-disqualify unrequested alternate/instrumental/acoustic/cover versions
    } else if (reqHas && !candHas) {
      score -= 220;
    }
  }

  // 1. Strict title match (hard-disqualify unrelated songs even if on the same artist's Topic channel)
  const titleWords = normTargetTitle.split(/\s+/).filter((w) => w.length >= 2);
  const titleMatchCount = titleWords.filter((w) => normTitle.includes(w)).length;
  const exactNormTitleMatch =
    normTitle === normTargetTitle ||
    normTitle === `${normArtist} ${normTargetTitle}` ||
    normTitle === `${normTargetTitle} ${normArtist}` ||
    normTitle.includes(normTargetTitle);

  if (exactNormTitleMatch) {
    score += 110;
  } else if (titleWords.length > 0 && titleMatchCount === titleWords.length) {
    score += 75;
  } else if (
    titleWords.length >= 2 &&
    titleMatchCount >= Math.ceil(titleWords.length * 0.75)
  ) {
    score += 20;
  } else {
    return -9999; // Completely different song
  }

  // 2. Detect Official YouTube Music Auto-Generated Art Track ("Provided to YouTube by ...") & Topic Channels
  const isProvidedMaster =
    lowerSnippet.includes("provided to youtube by") ||
    lowerSnippet.includes("auto-generated by youtube");
  const isExplicitTopicChannel =
    lowerChannel.endsWith("- topic") || lowerChannel.includes(" - topic");
  const isTopicChannel = isExplicitTopicChannel || isProvidedMaster;

  // Universal Topic Channel & "Provided to YouTube" Ownership Guard:
  // If a video is an auto-generated "Provided to YouTube" track or on a "- Topic" channel,
  // the channel owner and the primary artist right after the first "·" MUST match cleanArtist with word boundaries!
  if (isTopicChannel) {
    const topicOwner = normChannel.replace(/\s*topic.*$/, "").trim();
    const isGenericTopic =
      !topicOwner || topicOwner === "release" || topicOwner === "various artists";
    if (!isGenericTopic) {
      const ownerMatchesArtist =
        hasKeywordInText(topicOwner, normArtist) ||
        hasKeywordInText(normArtist, topicOwner);
      if (!ownerMatchesArtist) {
        return -9999; // Different artist's Topic channel (e.g. Zai, Akishi, Party Tyme)
      }
    }
  }

  if (isProvidedMaster && c.snippet.includes("·")) {
    const dotParts = c.snippet.split("·").map((p) => p.trim());
    if (dotParts.length >= 2) {
      // Only inspect the primary artist segment (dotParts[1] and dotParts[2]), not composers at the end
      const primaryPerformers = normalizeAlnum(dotParts.slice(1, 3).join(" "));
      const performerMatch =
        hasKeywordInText(primaryPerformers, normArtist) ||
        hasKeywordInText(normArtist, primaryPerformers);
      if (!performerMatch) {
        return -9999; // Provided to YouTube track belongs to a different artist!
      }
    }
  }

  // 3. Verify artist match with strict word boundaries (so "adie" never matches "ladies" and "maki" never matches "making")
  const cleanChannelOwner = normChannel.replace(/\s*topic.*$/, "").trim();
  const channelMatchesArtist =
    hasKeywordInText(normChannel, normArtist) ||
    (cleanChannelOwner.length >= 2 && hasKeywordInText(normArtist, cleanChannelOwner));
  const titleMatchesArtist = hasKeywordInText(normTitle, normArtist);
  const snippetMatchesArtist = hasKeywordInText(normSnippet, normArtist);
  const hasArtistMatch = channelMatchesArtist || titleMatchesArtist || snippetMatchesArtist;

  if (!hasArtistMatch) {
    return -9999; // Unrelated artist/channel
  } else {
    if (channelMatchesArtist) score += 85;
    if (titleMatchesArtist) score += 35;
  }

  const isOfficialAudio =
    hasArtistMatch &&
    (lowerTitle.includes("official audio") ||
      (lowerTitle.includes("audio") && !lowerTitle.includes("audio track")));
  const isOfficialLyric =
    lowerTitle.includes("official lyric video") ||
    lowerTitle.includes("lyric video") ||
    lowerTitle.includes("(lyrics)") ||
    lowerTitle.includes("[lyrics]");
  const isVerifiedLabel =
    /universal music|sony music|warner music|viva records|star music|polyeast|o\/c records|ivory music|tarsier|flipmusic|def jam|atlantic records|interscope|republic records|empire/i.test(
      lowerChannel
    );

  if (isProvidedMaster && exactNormTitleMatch && hasArtistMatch) {
    score += 310; // Guaranteed distributor studio master (0s intro, exact album audio)
  } else if (isTopicChannel && hasArtistMatch) {
    score += 240;
  }

  if (isOfficialAudio && (channelMatchesArtist || isVerifiedLabel)) {
    score += 160;
  } else if (isOfficialAudio) {
    score += 55;
  }

  if (isVerifiedLabel) {
    score += 75;
  }
  if (isOfficialLyric) {
    // Lyric videos often have 1-3s title cards/outro fades; keep them behind pure studio Topic/Audio masters
    score -= 35;
  }

  // 4. Strict Duration Lock (critical so audio matches LRC timestamps down to the second)
  if (expectedDuration > 0 && c.durationSec > 0) {
    const diff = Math.abs(c.durationSec - expectedDuration);
    if (diff <= 1) {
      score += isProvidedMaster || isTopicChannel ? 260 : 200; // Exact studio duration!
    } else if (diff <= 2) {
      score += isProvidedMaster || isTopicChannel ? 195 : 140;
    } else if (diff <= 3) {
      score += 55;
    } else if (diff <= 5) {
      score -= 45;
    } else if (diff <= 12) {
      score -= 150;
    } else {
      score -= Math.min(450, 180 + diff * 14); // Heavy penalty for trimmed uploads or long MV intros
    }
  }

  // 5. Penalize music videos (which often have intro dialogue/acting & embed restrictions)
  if (
    lowerTitle.includes("music video") ||
    lowerTitle.includes("official video") ||
    lowerTitle.includes("official mv") ||
    lowerTitle.includes(" m/v")
  ) {
    score -= 130;
    if (
      expectedDuration > 0 &&
      c.durationSec > 0 &&
      Math.abs(c.durationSec - expectedDuration) > 2
    ) {
      score -= 120;
    }
  }

  return score;
}

export async function resolveYoutubeVideos(
  title: string,
  artist: string,
  duration = 0,
  refresh = false
): Promise<string[]> {
  if (!legacyCachePurged) {
    legacyCachePurged = true;
    db.execute(sql`DELETE FROM youtube_cache WHERE key NOT LIKE 'v5:%'`).catch(() => {});
  }

  const effectiveDuration = await resolveCanonicalTrackDuration(title, artist, duration);
  const durBucket = effectiveDuration > 0 ? Math.round(effectiveDuration) : 0;
  const key = `v5:${artist}|${title}|${durBucket}`.toLowerCase().trim();

  if (!refresh) {
    try {
      const cached = await db.query.youtubeCache.findFirst({
        where: eq(youtubeCache.key, key),
      });
      if (cached && Array.isArray(cached.videoIds) && cached.videoIds.length > 0) {
        return cached.videoIds as string[];
      }
    } catch {
      // Ignore cache lookup errors and proceed to scrape
    }
  }

  // Preserve version keywords (e.g. Stripped, Remix, Mix) for search while stripping "feat./ft." noise
  const versionMatch = title.match(
    /\b(stripped|remix|mix|acoustic|unplugged|live|taylor's version|sped up|slowed|instrumental)\b/i
  );
  const versionSuffix = versionMatch ? ` ${versionMatch[1]}` : "";
  const baseCleanTitle =
    title
      .replace(/\s*[\(\[].*?[\)\]]/g, "")
      .trim()
      .replace(/[.!?,\\"'-]+$/, "") || title;
  const cleanTitle = `${baseCleanTitle}${versionSuffix}`.trim();
  const cleanArtist = artist.replace(/\s*(&|feat\.?|ft\.?|with|,|x).*$/i, "").trim() || artist;
  // Query 1 targets YouTube Music's auto-generated distributor studio masters ("Provided to YouTube by ...")
  const queries = [
    `${cleanArtist} ${cleanTitle} "Provided to YouTube"`,
    `${cleanArtist} ${cleanTitle} Topic`,
    `${cleanArtist} ${cleanTitle} Official Audio`,
    `${artist} - ${cleanTitle}`,
    `${cleanArtist} ${cleanTitle}`,
  ];

  const seen = new Set<string>();
  const candidates: VideoCandidate[] = [];

  for (let qIdx = 0; qIdx < Math.min(3, queries.length); qIdx++) {
    const q = queries[qIdx];
    try {
      const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
      const res = await axios.get(url, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          "Accept-Language": "en-US,en;q=0.9",
        },
        timeout: 6000,
      });

      const html = res.data;
      const jsonMatch =
        html.match(/var ytInitialData = ({.*?});<\/script>/) ||
        html.match(/ytInitialData = ({.*?});/);

      if (jsonMatch) {
        try {
          const parsed = JSON.parse(jsonMatch[1]);
          const contents =
            parsed.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer
              ?.contents;
          const items = contents?.[0]?.itemSectionRenderer?.contents || [];

          for (const item of items) {
            const v = item.videoRenderer;
            if (v && v.videoId && !seen.has(v.videoId)) {
              seen.add(v.videoId);
              const durSec = parseDurationText(v.lengthText?.simpleText);
              const vTitle = v.title?.runs?.[0]?.text || "";
              const vChannel = v.ownerText?.runs?.[0]?.text || "";
              const snipRuns =
                v.detailedMetadataSnippets?.[0]?.snippetText?.runs ||
                v.descriptionSnippet?.runs ||
                [];
              const vSnippet = Array.isArray(snipRuns)
                ? snipRuns.map((r: any) => r.text || "").join("")
                : "";

              const score = scoreCandidate(
                {
                  videoId: v.videoId,
                  title: vTitle,
                  channel: vChannel,
                  snippet: vSnippet,
                  durationSec: durSec,
                },
                cleanTitle,
                cleanArtist,
                effectiveDuration,
                title
              );
              if (score > -5000) {
                candidates.push({
                  videoId: v.videoId,
                  title: vTitle,
                  channel: vChannel,
                  snippet: vSnippet,
                  durationSec: durSec,
                  score,
                });
              }
            }
          }
        } catch {}
      }

      // Regex fallback if ytInitialData parsing was empty
      if (candidates.length === 0 && qIdx === queries.length - 1) {
        const videoRegex = /"videoId":"([0-9A-Za-z_-]{11})"/g;
        let match;
        while ((match = videoRegex.exec(html)) !== null) {
          const vid = match[1];
          if (!seen.has(vid)) {
            seen.add(vid);
            candidates.push({
              videoId: vid,
              title: "",
              channel: "",
              snippet: "",
              durationSec: 0,
              score: 0,
            });
          }
          if (candidates.length >= 10) break;
        }
      }

      // Always run at least queries[0] ("Provided to YouTube") and queries[1] ("Topic")
      const bestScore = candidates.reduce((max, c) => Math.max(max, c.score), -999);
      if (qIdx >= 1 && candidates.length >= 6 && bestScore >= 280) break;
    } catch {
      // Continue to next query
    }
  }

  // Sort candidates by score descending
  candidates.sort((a, b) => b.score - a.score);
  const collectedIds = candidates.map((c) => c.videoId);

  if (collectedIds.length > 0) {
    try {
      const expireAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days
      await db
        .insert(youtubeCache)
        .values({
          key,
          videoIds: collectedIds,
          expireAt,
        })
        .onConflictDoUpdate({
          target: youtubeCache.key,
          set: { videoIds: collectedIds, expireAt },
        });
    } catch {
      // Ignore cache write error
    }
  }

  return collectedIds;
}
