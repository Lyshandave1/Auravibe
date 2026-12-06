import axios from "axios";
import { db } from "../db/index.js";
import { youtubeCache } from "../db/schema.js";
import { eq } from "drizzle-orm";

interface CachedYoutube {
  key: string;
  videoIds: string[];
}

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
  durationSec: number;
  score: number;
}

function scoreCandidate(
  c: { videoId: string; title: string; channel: string; durationSec: number },
  cleanTitle: string,
  cleanArtist: string,
  expectedDuration = 0
): number {
  let score = 0;
  const lowerTitle = (c.title || "").toLowerCase();
  const lowerChannel = (c.channel || "").toLowerCase();
  const lowerArtist = cleanArtist.toLowerCase();

  // 1. Word matching to verify it's the correct track
  const titleWords = cleanTitle
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 2);
  const titleMatchCount = titleWords.filter((w) => lowerTitle.includes(w)).length;
  if (titleWords.length > 0 && titleMatchCount === 0) {
    score -= 150; // Wrong song / different language version
  } else if (titleMatchCount === titleWords.length) {
    score += 60; // All title words match
  }

  // 2. Channel & Source Quality (Official Topic / Label Audio first for reliable embed & perfect sync)
  const isTopicChannel = lowerChannel.endsWith("- topic") || lowerChannel.includes("topic");
  const isOfficialAudio =
    lowerTitle.includes("official audio") ||
    (lowerTitle.includes("audio") && !lowerTitle.includes("audio track"));
  const isOfficialLyric =
    lowerTitle.includes("official lyric video") || lowerTitle.includes("lyric video");
  const isOfficialLabel =
    /records|music|entertainment|universal|sony|warner|viva|star music|o\/c records/i.test(
      lowerChannel
    );

  if (isTopicChannel) {
    score += 220; // Official YouTube Music Topic (highest quality, never blocked, 0s intro)
  }
  if (isOfficialAudio) {
    score += 150; // Official Audio (clean studio cut)
  }
  if (isOfficialLabel) {
    score += 80; // Official record label channel
  }
  if (isOfficialLyric) {
    score += 60; // Official lyric video
  }
  if (lowerChannel.includes(lowerArtist) || lowerTitle.includes(lowerArtist)) {
    score += 40;
  }

  // 3. Duration matching (critical for lyrics synchronization!)
  if (expectedDuration > 0 && c.durationSec > 0) {
    const diff = Math.abs(c.durationSec - expectedDuration);
    if (diff <= 1) {
      score += 150; // Exact match to official studio track!
    } else if (diff <= 3) {
      score += 120; // Very close (normal silence buffer)
    } else if (diff <= 6) {
      score += 70;
    } else if (diff <= 15) {
      score += isTopicChannel || isOfficialAudio ? 40 : 10;
    } else if (diff <= 25) {
      score -= isTopicChannel || isOfficialAudio ? 20 : 60;
    } else {
      score -= Math.min(180, diff * 6); // Severe penalty for long music videos with intros/dialogue
    }
  }

  // 4. Penalize music videos (which often have intro dialogue/acting & embed restrictions)
  if (
    lowerTitle.includes("music video") ||
    lowerTitle.includes("official video") ||
    lowerTitle.includes("official mv") ||
    lowerTitle.includes(" m/v")
  ) {
    score -= 60;
    if (
      expectedDuration > 0 &&
      c.durationSec > 0 &&
      Math.abs(c.durationSec - expectedDuration) > 4
    ) {
      score -= 50;
    }
  }

  // 5. Penalize non-original versions
  if (
    /live|concert|acoustic|cover|remix|reaction|parody|teaser|trailer|karaoke|slowed|reverb|instrumental/i.test(
      lowerTitle
    )
  ) {
    score -= 150;
  }

  return score;
}

export async function resolveYoutubeVideos(
  title: string,
  artist: string,
  duration = 0,
  refresh = false
): Promise<string[]> {
  const key = `${artist}|${title}`.toLowerCase().trim();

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

  const cleanTitle =
    title
      .replace(/\s*[\(\[].*?[\)\]]/g, "")
      .trim()
      .replace(/[.!?,\\"'-]+$/, "") || title;
  const cleanArtist = artist.replace(/\s*(&|feat\.?|ft\.?|with|,|x).*$/i, "").trim() || artist;

  const queries = [
    `${cleanArtist} ${cleanTitle} Topic`,
    `${cleanArtist} ${cleanTitle} Official Audio`,
    `${artist} ${cleanTitle} Audio`,
    `${cleanArtist} - Topic ${cleanTitle}`,
    `${artist} - ${cleanTitle}`,
    `${cleanArtist} ${cleanTitle} Lyrics`,
    `${cleanArtist} ${cleanTitle}`,
  ];

  const seen = new Set<string>();
  const candidates: VideoCandidate[] = [];

  for (const q of queries.slice(0, 4)) {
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
              const score = scoreCandidate(
                { videoId: v.videoId, title: vTitle, channel: vChannel, durationSec: durSec },
                cleanTitle,
                cleanArtist,
                duration
              );
              candidates.push({
                videoId: v.videoId,
                title: vTitle,
                channel: vChannel,
                durationSec: durSec,
                score,
              });
            }
          }
        } catch {}
      }

      // Regex fallback if ytInitialData parsing was empty
      if (candidates.length === 0) {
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
              durationSec: 0,
              score: 0,
            });
          }
          if (candidates.length >= 10) break;
        }
      }

      if (candidates.length >= 6) break;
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
