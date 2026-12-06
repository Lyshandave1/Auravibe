import React, { useEffect, useState, useRef, useMemo, useCallback } from "react";
import { api } from "@/lib/api";
import { usePlayer } from "@/context/PlayerContext";
import { Loader2, Music4 } from "lucide-react";
import { Song, LyricsResponse, SyncedLyricLine } from "@/types/api";

export interface LyricsProps {
  song: Song | null;
}

interface ComputedWord {
  text: string;
  start: number;
  end: number;
}

interface EnrichedLine {
  index: number;
  startTime: number;
  vocalEndTime: number;
  nextLineTime: number;
  text: string;
  words: ComputedWord[];
  hasInterludeAfter: boolean;
  interludeStart: number;
  interludeEnd: number;
}

const FUNCTION_WORDS = new Set([
  // English unstressed function words / prepositions / articles / pronouns
  "if", "you", "in", "the", "of", "to", "at", "with", "a", "an", "on", "for",
  "and", "or", "so", "but", "as", "by", "is", "it", "its", "it's", "i", "i'm",
  "i'll", "i'd", "i've", "you're", "you'd", "you'll", "you've", "we", "we're",
  "we'll", "he", "she", "they", "me", "my", "your", "our", "his", "her", "be",
  "do", "did", "can", "just", "not", "no", "that", "this", "from", "up", "out",
  // Tagalog / OPM unstressed clitics & markers
  "ang", "nang", "ng", "sa", "na", "pa", "ba", "ko", "mo", "ka", "ay", "at",
  "ni", "kay", "para", "mga", "si", "sina", "ito", "iyan", "iyon", "lang",
  "din", "rin", "daw", "raw", "po", "ho", "o", "eh",
]);

function countWordSyllables(word: string): number {
  const clean = word.replace(/[^a-zA-Z0-9\u00C0-\u024F']/g, "");
  const alphaOnly = clean.replace(/'/g, "");
  const vowelClusters = alphaOnly.match(/[aeiouyAEIOUY\u00C0-\u024F]+/g);
  return vowelClusters ? vowelClusters.length : Math.max(1, Math.ceil(alphaOnly.length / 3));
}

function estimateWordWeight(
  word: string,
  isLastWord: boolean,
  isRapCadence = false
): { weight: number; pauseAfter: number } {
  const clean = word.replace(/[^a-zA-Z0-9\u00C0-\u024F']/g, "");
  const lower = clean.toLowerCase();
  const alphaOnly = clean.replace(/'/g, "");
  const syllables = countWordSyllables(word);

  const isFunctionWord = !isLastWord && FUNCTION_WORDS.has(lower);
  let weight: number;

  if (isRapCadence) {
    // Rapid rap cadence (e.g. Flow G, Hev Abi, Shanti Dope):
    // Syllables land on a tight 16th-note rhythmic grid with minimal sustain variance
    if (isFunctionWord) {
      weight = syllables > 1 ? 0.85 : 0.68;
    } else {
      const charBonus = Math.min(0.65, alphaOnly.length * 0.05);
      weight = Math.max(0.75, syllables * 0.82 + charBonus);
    }
  } else if (isFunctionWord) {
    // Singers articulate unstressed function words ("If you", "in the middle of the", "ang", "nang") rapidly
    weight = syllables > 1 ? 0.65 : 0.5;
  } else {
    // Content words scale with syllable count + long-vowel / open-coda sustain bonus
    const charBonus = Math.min(1.2, alphaOnly.length * 0.08);
    const openEndingBonus = /[aeiouyAEIOUYhHwW]$/.test(alphaOnly) ? 0.16 : 0;
    weight = Math.max(0.8, syllables * 0.85 + charBonus + openEndingBonus);
  }

  let pauseAfter = 0;
  if (/[,;]$/.test(word) && !isLastWord) {
    weight *= isRapCadence ? 1.12 : 1.28;
    pauseAfter = isRapCadence ? 0.05 : 0.11;
  } else if (/[.!?\u2026\u2014\u2013-]$/.test(word) && !isLastWord) {
    weight *= isRapCadence ? 1.15 : 1.35;
    pauseAfter = isRapCadence ? 0.07 : 0.14;
  }

  if (isLastWord) {
    if (isRapCadence) {
      // Rappers deliver the bar's final word on-grid without holding a long melodic sustain
      weight = weight * 1.08;
    } else {
      // Balanced melodic phrase-end sustain so earlier words in the line never rush ahead
      weight = weight * 1.45 + 0.3;
    }
    pauseAfter = 0;
  }

  return {
    weight,
    pauseAfter,
  };
}

function buildEnrichedLines(synced: SyncedLyricLine[], songDuration = 0): EnrichedLine[] {
  if (!synced || synced.length === 0) return [];

  return synced.map((line, idx) => {
    const startTime = Number((line as any)?.t ?? line.time ?? 0);
    const fallbackEnd = songDuration > startTime ? songDuration : startTime + 6;
    const nextLineTime =
      idx + 1 < synced.length
        ? Math.max(startTime + 0.25, Number((synced[idx + 1] as any)?.t ?? synced[idx + 1].time ?? 0))
        : fallbackEnd;

    const rawGap = Math.max(0.25, nextLineTime - startTime);
    const text = (line.text || "").trim();

    // 1. If Enhanced LRC / YRC studio word timestamps are present, use exact word timings
    if (line.words && line.words.length > 0) {
      const exactWords: ComputedWord[] = line.words.map((w, wIdx) => {
        const wStart = Math.max(startTime, Number(w.time ?? startTime));
        const isLast = wIdx + 1 === line.words!.length;
        const nextWStart = !isLast
          ? Number(line.words![wIdx + 1].time ?? wStart + 0.3)
          : line.endTime && line.endTime > wStart
          ? Math.min(nextLineTime, line.endTime)
          : Math.min(nextLineTime, wStart + 0.85);
        const wEnd = w.endTime
          ? Math.min(nextLineTime, Math.max(wStart + 0.06, w.endTime))
          : Math.max(wStart + 0.08, nextWStart);
        return { text: w.text, start: wStart, end: wEnd };
      });
      const vocalEndTime = exactWords[exactWords.length - 1]?.end ?? Math.min(nextLineTime, startTime + 3);
      const interludeGap = nextLineTime - vocalEndTime;
      const hasInterludeAfter = idx + 1 < synced.length && interludeGap >= 4.5;
      return {
        index: idx,
        startTime,
        vocalEndTime,
        nextLineTime,
        text,
        words: exactWords,
        hasInterludeAfter,
        interludeStart: vocalEndTime + 0.25,
        interludeEnd: nextLineTime - 0.15,
      };
    }

    // 2. Adaptive Rap & Melodic Ballad Prosodic Phrasing Engine for line-level LRC
    const tokens = text ? text.split(/\s+/) : [];
    if (tokens.length === 0) {
      return {
        index: idx,
        startTime,
        vocalEndTime: startTime + 0.5,
        nextLineTime,
        text,
        words: [],
        hasInterludeAfter: false,
        interludeStart: startTime,
        interludeEnd: nextLineTime,
      };
    }

    const totalSyllables = tokens.reduce((acc, tok) => acc + countWordSyllables(tok), 0);
    const syllablesPerSec = totalSyllables / rawGap;
    const wordsPerSec = tokens.length / rawGap;
    const isRapCadence =
      syllablesPerSec >= 4.0 ||
      wordsPerSec >= 2.5 ||
      (rawGap <= 2.25 && tokens.length >= 4 && totalSyllables >= 7);

    const metrics = tokens.map((tok, tIdx) =>
      estimateWordWeight(tok, tIdx === tokens.length - 1, isRapCadence)
    );
    const totalWeight = metrics.reduce((acc, m) => acc + m.weight, 0);

    // Check neighboring line gaps to distinguish a slow-tempo ballad (where every verse line is 6-12s long)
    // from an isolated long instrumental break after a normal 3s line.
    const prevStart =
      idx > 0 ? Number((synced[idx - 1] as any)?.t ?? synced[idx - 1].time ?? startTime) : startTime;
    const prevGap = idx > 0 ? Math.max(0.25, startTime - prevStart) : rawGap;
    const nextNextStart =
      idx + 2 < synced.length
        ? Number((synced[idx + 2] as any)?.t ?? synced[idx + 2].time ?? nextLineTime + rawGap)
        : nextLineTime + rawGap;
    const nextGap = idx + 1 < synced.length ? Math.max(0.25, nextNextStart - nextLineTime) : rawGap;
    const neighborAvgGap = (prevGap + nextGap) / 2;

    let vocalDuration: number;
    if (line.endTime && line.endTime > startTime + 0.4) {
      // Explicit vocal-end timestamp marker from LRC (e.g. [00:14.99] empty line)
      vocalDuration = Math.min(rawGap - 0.12, line.endTime - startTime);
    } else if (isRapCadence) {
      // Fast rap bars fill ~94% of the bar up to the next downbeat
      const maxRapWindow = Math.max(0.45, totalSyllables * 0.25 + 0.4);
      vocalDuration = Math.min(rawGap - 0.06, Math.max(0.4, Math.min(rawGap * 0.94, maxRapWindow)));
    } else if (rawGap <= 8.5 || (rawGap <= 13.5 && neighborAvgGap >= 4.5)) {
      // Consecutive singing lines (including OPM/ballad verses): cap by natural phrase length so
      // short 2-word lines ("Nahanap kita") don't drag across a 6s breath pause
      const naturalPhraseCap = Math.max(1.6, tokens.length * 0.85 + totalSyllables * 0.16 + 0.95);
      vocalDuration = Math.min(
        rawGap - 0.25,
        Math.max(1.0, Math.min(rawGap * 0.86, naturalPhraseCap))
      );
    } else {
      // True mid-song instrumental interlude after a normal-tempo line
      const naturalDur = Math.max(1.8, Math.min(7.2, totalWeight * 0.46));
      vocalDuration = Math.min(rawGap - 0.5, naturalDur);
    }

    const rawTotalPause = metrics.reduce((acc, m) => acc + m.pauseAfter, 0);
    const maxPauseBudget = vocalDuration * (isRapCadence ? 0.12 : 0.2);
    const pauseScale = rawTotalPause > maxPauseBudget && rawTotalPause > 0 ? maxPauseBudget / rawTotalPause : 1;
    const singingBudget = Math.max(0.2, vocalDuration - rawTotalPause * pauseScale);

    const vocalEndTime = startTime + vocalDuration;
    let cursor = startTime;
    const computedWords: ComputedWord[] = tokens.map((token, tIdx) => {
      const m = metrics[tIdx];
      const dur = (m.weight / Math.max(0.1, totalWeight)) * singingBudget;
      const wStart = cursor;
      const wEnd = wStart + Math.max(0.05, dur);
      cursor = wEnd + m.pauseAfter * pauseScale;
      return {
        text: token,
        start: wStart,
        end: wEnd,
      };
    });

    const interludeGap = nextLineTime - vocalEndTime;
    const hasInterludeAfter = idx + 1 < synced.length && interludeGap >= 4.8;

    return {
      index: idx,
      startTime,
      vocalEndTime,
      nextLineTime,
      text,
      words: computedWords,
      hasInterludeAfter,
      interludeStart: vocalEndTime + 0.3,
      interludeEnd: nextLineTime - 0.15,
    };
  });
}

const lyricsMemoryCache = new Map<string, LyricsResponse>();
const inFlightLyricsFrontend = new Map<string, Promise<LyricsResponse | null>>();

function getLyricsCacheKey(song?: Song | null): string {
  if (!song) return "";
  return `v8::${song.id || ""}::${(song.title || "").toLowerCase()}::${(song.artist || "").toLowerCase()}::${(song.album || "").toLowerCase()}`;
}

export function prefetchLyricsForSong(song?: Song | null): Promise<LyricsResponse | null> {
  if (!song || !song.title || !song.artist) return Promise.resolve(null);
  const cacheKey = getLyricsCacheKey(song);
  if (!cacheKey) return Promise.resolve(null);
  if (lyricsMemoryCache.has(cacheKey)) {
    return Promise.resolve(lyricsMemoryCache.get(cacheKey)!);
  }
  if (inFlightLyricsFrontend.has(cacheKey)) {
    return inFlightLyricsFrontend.get(cacheKey)!;
  }
  const initDur = Math.round(song.duration || 0);
  const promise = api
    .get<LyricsResponse>("/lyrics", {
      params: {
        title: song.title,
        artist: song.artist,
        album: song.album || "",
        duration: initDur,
        source: song.source || "",
        source_id: song.providerId || song.id || "",
      },
    })
    .then((r) => {
      if (r.data?.found && ((r.data.synced && r.data.synced.length > 0) || r.data.plain)) {
        lyricsMemoryCache.set(cacheKey, r.data);
      }
      return r.data || null;
    })
    .catch(() => null)
    .finally(() => {
      inFlightLyricsFrontend.delete(cacheKey);
    });

  inFlightLyricsFrontend.set(cacheKey, promise);
  return promise;
}

interface LyricLineItemProps {
  line: EnrichedLine;
  index: number;
  isActive: boolean;
  isPast: boolean;
  isJustPassed: boolean;
  isUserScrolling: boolean;
  onLineClick: (time: number, idx: number) => void;
  showInterludeAfter: boolean;
  onInterludeClick: (time: number, nextIdx: number) => void;
  registerLineRef: (idx: number, el: HTMLDivElement | null) => void;
  registerInterludeRef: (idx: number, el: HTMLDivElement | null) => void;
}

const LyricLineItem = React.memo(function LyricLineItem({
  line,
  index,
  isActive,
  isPast,
  isJustPassed,
  isUserScrolling,
  onLineClick,
  showInterludeAfter,
  onInterludeClick,
  registerLineRef,
  registerInterludeRef,
}: LyricLineItemProps) {
  let opacity = 1;

  if (isUserScrolling) {
    opacity = isActive ? 1 : 0.85;
  } else if (isActive) {
    opacity = 1;
  } else if (isJustPassed) {
    // Keep the immediately finished line softly visible in dim gray above the active line (never bright white!)
    opacity = 0.52;
  } else if (isPast) {
    // Older finished lines fade cleanly out at the top
    opacity = 0;
  } else {
    // Upcoming lines: keep parent opacity at 0.96 so .am-word's 0.48 alpha renders crisp & readable
    opacity = 0.96;
  }

  return (
    <React.Fragment>
      <div
        ref={(el) => registerLineRef(index, el)}
        onClick={() => onLineClick(line.startTime, index)}
        style={{
          opacity,
          pointerEvents: isPast && !isJustPassed && !isUserScrolling ? "none" : "auto",
        }}
        className={`am-lyric-line origin-left cursor-pointer rounded-2xl py-2 -mx-2 px-2 hover:opacity-100 font-apple-lyrics text-[1.6rem] xs:text-[1.85rem] sm:text-[2.35rem] lg:text-[2.75rem] font-black tracking-[-0.014em] [word-spacing:0.06em] leading-[1.26] sm:leading-[1.3] ${
          isActive ? "text-white am-lyric-line-active" : ""
        }`}
      >
        {line.words.map((w, wIdx) => (
          <React.Fragment key={wIdx}>
            <span
              className="am-word"
              style={
                !isActive
                  ? ({ "--word-fill": "-10%" } as React.CSSProperties)
                  : undefined
              }
            >
              {w.text}
            </span>
            {wIdx < line.words.length - 1 ? " " : ""}
          </React.Fragment>
        ))}
      </div>

      {/* Mid-Song 3-Dot Instrumental Interlude (overlay without shifting line offsets below!) */}
      {line.hasInterludeAfter && (
        <div
          ref={(el) => registerInterludeRef(index, el)}
          onClick={() => onInterludeClick(Math.max(0, line.nextLineTime - 0.3), index + 1)}
          className={`flex items-center gap-3 origin-left cursor-pointer transition-opacity duration-300 h-2 overflow-visible ${
            showInterludeAfter
              ? "opacity-100"
              : "opacity-0 pointer-events-none"
          }`}
          title="Skip instrumental break"
        >
          <span
            data-am-dot
            className="w-3 h-3 sm:w-3.5 sm:h-3.5 rounded-full bg-white shadow-[0_0_12px_rgba(255,255,255,0.7)] transition-transform duration-150"
          />
          <span
            data-am-dot
            className="w-3 h-3 sm:w-3.5 sm:h-3.5 rounded-full bg-white shadow-[0_0_12px_rgba(255,255,255,0.7)] transition-transform duration-150"
          />
          <span
            data-am-dot
            className="w-3 h-3 sm:w-3.5 sm:h-3.5 rounded-full bg-white shadow-[0_0_12px_rgba(255,255,255,0.7)] transition-transform duration-150"
          />
        </div>
      )}
    </React.Fragment>
  );
});

export function Lyrics({ song }: LyricsProps) {
  const { actualDuration, isPlaying, seek, getPreciseTime, queue, currentIndex } = usePlayer();
  const [data, setData] = useState<LyricsResponse | null>(() => {
    const k = getLyricsCacheKey(song);
    return k && lyricsMemoryCache.has(k) ? lyricsMemoryCache.get(k)! : null;
  });
  const [loading, setLoading] = useState<boolean>(() => {
    const k = getLyricsCacheKey(song);
    return !(k && lyricsMemoryCache.has(k));
  });
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [interludeIndex, setInterludeIndex] = useState<number | null>(null);
  const [isUserScrolling, setIsUserScrolling] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);
  const introDotsRef = useRef<HTMLDivElement | null>(null);
  const interludeDotsRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const userScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeIndexRef = useRef<number>(-1);
  const interludeIndexRef = useRef<number | null>(null);
  const isUserScrollingRef = useRef<boolean>(false);
  const targetScrollTopRef = useRef<number>(0);
  const currentScrollTopRef = useRef<number>(0);
  const scrollStartTopRef = useRef<number>(0);
  const scrollStartTimeRef = useRef<number>(0);
  const isAutoScrollingRef = useRef<boolean>(false);
  const scrollInitializedRef = useRef<boolean>(false);
  const lastFetchedDurRef = useRef<number>(0);
  const lastEffectiveTimeRef = useRef<number>(0);

  // Cached layout coordinates to eliminate forced synchronous reflows inside rAF loop
  const lineOffsetsRef = useRef<number[]>([]);
  const containerHeightRef = useRef<number>(0);

  // Cached active line DOM word elements (zero querySelectorAll inside 60fps loop!)
  const activeWordElsRef = useRef<HTMLSpanElement[]>([]);
  const lastActiveWordIndexRef = useRef<number>(-99999);

  // Fetch lyrics for current song (0ms instant memory cache + background fetch)
  useEffect(() => {
    if (!song) return;
    setActiveIndex(-1);
    setInterludeIndex(null);
    activeIndexRef.current = -1;
    interludeIndexRef.current = null;
    scrollInitializedRef.current = false;
    targetScrollTopRef.current = 0;
    currentScrollTopRef.current = 0;
    scrollStartTopRef.current = 0;
    scrollStartTimeRef.current = 0;
    isAutoScrollingRef.current = false;
    lastEffectiveTimeRef.current = 0;
    lineOffsetsRef.current = [];
    activeWordElsRef.current = [];
    lastActiveWordIndexRef.current = -99999;
    const initDur = Math.round(song.duration || 0);
    lastFetchedDurRef.current = initDur;

    const cacheKey = getLyricsCacheKey(song);
    const cached = cacheKey ? lyricsMemoryCache.get(cacheKey) : undefined;
    if (cached) {
      setData(cached);
      setLoading(false);
      return;
    }

    setLoading(true);
    setData(null);
    let alive = true;

    prefetchLyricsForSong(song)
      .then((resData) => {
        if (alive) {
          setData(resData || { found: false, synced: [], plain: "", source: "none" });
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [song?.id]); // eslint-disable-line

  // Pre-fetch lyrics in the background for upcoming & previous tracks in queue (staggered to avoid burst rate limits)
  useEffect(() => {
    if (!queue || queue.length === 0 || currentIndex < 0) return;
    const offsets = [1, 2, 3, -1];
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    offsets.forEach((offset, i) => {
      const t = setTimeout(() => {
        const nextIdx = (currentIndex + offset + queue.length) % queue.length;
        const candidate = queue[nextIdx];
        if (!candidate || candidate.id === song?.id) return;
        prefetchLyricsForSong(candidate).catch(() => {});
      }, 250 + i * 400);
      timers.push(t);
    });
    return () => {
      timers.forEach((t) => clearTimeout(t));
    };
  }, [currentIndex, queue, song?.id]);

  // If the actual playing audio duration differs significantly (>= 8s) from initial metadata duration
  // AND we do not already have a well-matched synced LRC track, re-query /lyrics with actualDuration.
  // Never re-fetch mid-playback for 2-5s YouTube outro differences, which would reset scroll position!
  useEffect(() => {
    if (!song || !actualDuration || actualDuration <= 0) return;
    const roundedActual = Math.round(actualDuration);
    const lrcDur = Number(data?.lrcDuration || 0);
    // If we already have valid synced lyrics within 8 seconds of actual audio duration, keep them untouched!
    if (
      data?.found &&
      data.synced &&
      data.synced.length > 0 &&
      (lrcDur <= 0 || Math.abs(roundedActual - lrcDur) < 8)
    ) {
      return;
    }
    const diffFromFetched =
      lastFetchedDurRef.current > 0 ? Math.abs(roundedActual - lastFetchedDurRef.current) : 0;
    if (diffFromFetched >= 8) {
      lastFetchedDurRef.current = roundedActual;
      let alive = true;
      const cacheKey = getLyricsCacheKey(song);
      api
        .get<LyricsResponse>("/lyrics", {
          params: {
            title: song.title,
            artist: song.artist,
            album: song.album || "",
            duration: roundedActual,
            source: song.source || "",
            source_id: song.providerId || song.id || "",
          },
        })
        .then((r) => {
          if (r.data?.found && r.data.synced?.length > 0) {
            if (cacheKey) lyricsMemoryCache.set(cacheKey, r.data);
            if (alive) setData(r.data);
          }
        })
        .catch(() => {});
      return () => {
        alive = false;
      };
    }
  }, [song, actualDuration, data?.found, data?.synced, data?.lrcDuration]);

  const synced = useMemo(() => data?.synced || [], [data?.synced]);
  const enrichedLines = useMemo(
    () => buildEnrichedLines(synced, song?.duration || 0),
    [synced, song?.duration]
  );

  // Measure and cache layout positions
  const measureLayout = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    containerHeightRef.current = container.clientHeight;
    lineOffsetsRef.current = lineRefs.current.map((el) => (el ? el.offsetTop : 0));
  }, []);

  useEffect(() => {
    if (enrichedLines.length === 0) return;
    const syncContainerLayout = (snapScroll = false) => {
      const prevHeight = containerHeightRef.current;
      measureLayout();
      const nextTarget = computeTargetScrollTop(activeIndexRef.current);
      targetScrollTopRef.current = nextTarget;
      // When switching from hidden mobile player tab (0px) to visible lyrics tab, snap immediately to active line
      if (
        (snapScroll || (prevHeight === 0 && containerHeightRef.current > 0)) &&
        containerRef.current &&
        !isUserScrollingRef.current
      ) {
        containerRef.current.scrollTop = nextTarget;
        currentScrollTopRef.current = nextTarget;
        scrollStartTopRef.current = nextTarget;
        isAutoScrollingRef.current = false;
        scrollInitializedRef.current = true;
      }
    };

    const timer = setTimeout(() => {
      syncContainerLayout(false);
    }, 80);

    const onResize = () => syncContainerLayout(false);
    window.addEventListener("resize", onResize, { passive: true });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && containerRef.current) {
      ro = new ResizeObserver(() => {
        syncContainerLayout(false);
      });
      ro.observe(containerRef.current);
    }

    return () => {
      clearTimeout(timer);
      window.removeEventListener("resize", onResize);
      if (ro) ro.disconnect();
    };
  }, [enrichedLines, measureLayout]); // eslint-disable-line

  // Studio Master Zero-Offset Lock + Record-Label Intro-Bumper Compensation:
  // When audio duration matches studio LRC duration within 3.5s, offset is 0.0s (1:1 studio master lock).
  // If the only available YouTube audio is 3.5s–18s longer than the studio LRC (e.g. a 323s label upload
  // with a ~5.8s intro logo bumper + ~5s end card playing against a 312s studio LRC), delay lyrics
  // proportionally so lyrics never run ahead of the singer's voice.
  const effectiveSyncOffset = useMemo(() => {
    const lrcDur = Number(data?.lrcDuration || song?.duration || 0);
    if (actualDuration > 45 && lrcDur > 45) {
      const extraSec = actualDuration - lrcDur;
      if (extraSec >= 3.5 && extraSec <= 18) {
        return -Math.min(7.5, Math.round(extraSec * 0.53 * 100) / 100);
      }
    }
    return 0;
  }, [actualDuration, data?.lrcDuration, song?.duration]);

  // Helper to paint 3-dot instrumental countdown
  const updateDotsElement = useCallback((el: HTMLDivElement | null, ratio: number) => {
    if (!el) return;
    const clamped = Math.max(0, Math.min(1, ratio));
    const dots = el.querySelectorAll<HTMLSpanElement>("[data-am-dot]");
    dots.forEach((dot, idx) => {
      const segStart = idx / 3;
      const segEnd = (idx + 1) / 3;
      const localPct = Math.max(0, Math.min(1, (clamped - segStart) / (segEnd - segStart)));
      const opacity = 0.22 + localPct * 0.78;
      const scale = 0.88 + Math.sin(localPct * Math.PI) * 0.28 + (localPct >= 1 ? 0.12 : 0);
      dot.style.opacity = opacity.toFixed(3);
      dot.style.transform = `scale(${scale.toFixed(3)})`;
    });
  }, []);

  // Helper to reset all words on a non-active line to un-sung dim state (--word-fill: -10%)
  const setLineWordsState = useCallback((lineIdx: number, _mode: "past" | "future") => {
    const lineEl = lineRefs.current[lineIdx];
    if (!lineEl) return;
    const wordEls = lineEl.querySelectorAll<HTMLSpanElement>(".am-word");
    wordEls.forEach((wEl) => {
      wEl.style.setProperty("--word-fill", "-10%");
    });
  }, []);

  // Recompute target scroll position using cached layout offsets (zero synchronous DOM reflow inside rAF!)
  const computeTargetScrollTop = useCallback((targetLineIdx: number) => {
    const ch = containerHeightRef.current || containerRef.current?.clientHeight || 600;
    if (targetLineIdx < 0) {
      const off = lineOffsetsRef.current[0] || introDotsRef.current?.offsetTop || 0;
      return Math.max(0, off - ch * 0.24);
    }
    const cachedOff = lineOffsetsRef.current[targetLineIdx];
    const off =
      cachedOff && cachedOff > 0
        ? cachedOff
        : lineRefs.current[targetLineIdx]?.offsetTop ?? 0;
    if (off > 0) lineOffsetsRef.current[targetLineIdx] = off;
    return Math.max(0, off - ch * 0.24);
  }, []);

  // Start a C1-continuous cubic ease-in-out scroll glide (zero Frame-1 snap, zero mid-curve kink, zero tail jump)
  const startSmoothScrollTo = useCallback((targetTop: number) => {
    const container = containerRef.current;
    if (!container) return;
    const cur = container.scrollTop;
    currentScrollTopRef.current = cur;
    scrollStartTopRef.current = cur;
    targetScrollTopRef.current = targetTop;
    scrollStartTimeRef.current = typeof performance !== "undefined" ? performance.now() : Date.now();
    isAutoScrollingRef.current = Math.abs(targetTop - cur) > 0.5;
    if (!isAutoScrollingRef.current) {
      container.scrollTop = targetTop;
      currentScrollTopRef.current = targetTop;
    }
  }, []);

  // 60fps High-Precision Synchronization + Finite 380ms Cubic Ease-Out Line Scroll
  useEffect(() => {
    if (enrichedLines.length === 0) return;

    let cancelled = false;
    let rafId: number | null = null;

    const tick = () => {
      if (cancelled) return;

      const rawTime = getPreciseTime ? getPreciseTime() : 0;
      let effectiveTime = rawTime + effectiveSyncOffset;

      // Monotonic guard: strictly prevent micro-regressions while playing unless intentional backward seek
      if (isPlaying) {
        if (effectiveTime < lastEffectiveTimeRef.current) {
          if (lastEffectiveTimeRef.current - effectiveTime > 1.2) {
            // Intentional rewind/seek backwards
            lastEffectiveTimeRef.current = effectiveTime;
          } else {
            // Suppress micro-jitter regression
            effectiveTime = lastEffectiveTimeRef.current;
          }
        } else {
          lastEffectiveTimeRef.current = effectiveTime;
        }
      } else {
        lastEffectiveTimeRef.current = effectiveTime;
      }

      const firstStart = enrichedLines[0].startTime;
      let nextActive = -1;
      let nextInterlude: number | null = null;

      if (effectiveTime < firstStart) {
        nextActive = -1;
        if (firstStart >= 2.0) {
          nextInterlude = -1;
          const introRatio = Math.max(0, Math.min(1, effectiveTime / Math.max(0.5, firstStart - 0.15)));
          updateDotsElement(introDotsRef.current, introRatio);
        }
      } else {
        let lo = 0;
        let hi = enrichedLines.length - 1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          const l = enrichedLines[mid];
          if (effectiveTime < l.startTime) {
            hi = mid - 1;
          } else if (effectiveTime >= l.nextLineTime && mid < enrichedLines.length - 1) {
            lo = mid + 1;
          } else {
            nextActive = mid;
            break;
          }
        }
        if (nextActive === -1 && effectiveTime >= enrichedLines[enrichedLines.length - 1].startTime) {
          nextActive = enrichedLines.length - 1;
        }
      }

      // If playing and not seeking backwards, prevent nextActive from flapping backward by 1 line
      if (isPlaying && nextActive < activeIndexRef.current && activeIndexRef.current >= 0) {
        const curLine = enrichedLines[activeIndexRef.current];
        if (curLine && effectiveTime >= curLine.startTime - 0.4) {
          nextActive = activeIndexRef.current;
        }
      }

      // If active line changed, transition line states, cache word elements, and start finite 380ms scroll tween
      if (nextActive !== activeIndexRef.current) {
        const prevIdx = activeIndexRef.current;
        if (prevIdx >= 0) {
          const minIdx = Math.min(prevIdx, nextActive < 0 ? 0 : nextActive);
          const maxIdx = Math.max(prevIdx, nextActive < 0 ? enrichedLines.length - 1 : nextActive);
          for (let i = minIdx; i <= maxIdx; i++) {
            if (i < nextActive) setLineWordsState(i, "past");
            else if (i > nextActive) setLineWordsState(i, "future");
          }
        } else if (nextActive >= 0) {
          for (let i = 0; i < nextActive; i++) {
            setLineWordsState(i, "past");
          }
        }

        activeIndexRef.current = nextActive;
        setActiveIndex(nextActive);
        lastActiveWordIndexRef.current = -99999;

        // Cache the active line's word elements (Zero DOM queries inside the per-frame loop!)
        if (nextActive >= 0 && lineRefs.current[nextActive]) {
          activeWordElsRef.current = Array.from(
            lineRefs.current[nextActive]!.querySelectorAll<HTMLSpanElement>(".am-word")
          );
          activeWordElsRef.current.forEach((el) => el.style.setProperty("--word-fill", "-10%"));
        } else {
          activeWordElsRef.current = [];
        }

        const newTarget = computeTargetScrollTop(nextActive);
        targetScrollTopRef.current = newTarget;
        const container = containerRef.current;
        if (container && !isUserScrollingRef.current) {
          if (!scrollInitializedRef.current) {
            scrollInitializedRef.current = true;
            currentScrollTopRef.current = newTarget;
            container.scrollTop = newTarget;
            isAutoScrollingRef.current = false;
          } else {
            startSmoothScrollTo(newTarget);
          }
        }
      } else if (!scrollInitializedRef.current && containerRef.current) {
        const initTarget = computeTargetScrollTop(nextActive);
        targetScrollTopRef.current = initTarget;
        currentScrollTopRef.current = initTarget;
        containerRef.current.scrollTop = initTarget;
        scrollInitializedRef.current = true;
      }

      // Advance C1-continuous cubic S-curve (easeInOutCubic) scroll glide:
      // Smoothly accelerates from 0 velocity and smoothly decelerates to 0 velocity with zero discontinuity
      const container = containerRef.current;
      if (container && !isUserScrollingRef.current && isAutoScrollingRef.current) {
        const nowPerf = typeof performance !== "undefined" ? performance.now() : Date.now();
        const curLineGap =
          nextActive >= 0 && enrichedLines[nextActive]
            ? enrichedLines[nextActive].nextLineTime - enrichedLines[nextActive].startTime
            : 3.5;
        const durationMs = curLineGap < 2.0 ? 320 : 450;
        const t = Math.min(1, Math.max(0, (nowPerf - scrollStartTimeRef.current) / durationMs));
        const ease =
          t < 0.35
            ? (1 / 0.35) * t * t
            : 1 - Math.pow(1 - t, 3) / Math.pow(0.65, 2);
        const clampedEase = Math.min(1, Math.max(0, ease));
        const nextScrollTop =
          scrollStartTopRef.current +
          (targetScrollTopRef.current - scrollStartTopRef.current) * clampedEase;
        if (t >= 1) {
          container.scrollTop = targetScrollTopRef.current;
          currentScrollTopRef.current = targetScrollTopRef.current;
          isAutoScrollingRef.current = false;
        } else {
          currentScrollTopRef.current = nextScrollTop;
          container.scrollTop = nextScrollTop;
        }
      }

      // 60/120fps Pure GPU-Accelerated Single-Word Videoke Wipe
      if (nextActive >= 0) {
        const activeLine = enrichedLines[nextActive];
        const wordEls = activeWordElsRef.current;
        const numWords = activeLine.words.length;

        if (wordEls.length === numWords && numWords > 0) {
          // Find the currently singing word and how many words have completed
          let currentWordIdx = -1;
          let completedCount = 0;
          for (let w = 0; w < numWords; w++) {
            const word = activeLine.words[w];
            if (effectiveTime < word.start) {
              break;
            }
            if (effectiveTime <= word.end) {
              currentWordIdx = w;
              break;
            }
            completedCount = w + 1;
          }

          // Encode state as a single integer so intra-line comma pauses keep prior words filled at 110%
          const wordStateKey = currentWordIdx >= 0 ? currentWordIdx : -(completedCount + 1);
          if (wordStateKey !== lastActiveWordIndexRef.current) {
            lastActiveWordIndexRef.current = wordStateKey;
            for (let i = 0; i < completedCount && i < numWords; i++) {
              wordEls[i].style.setProperty("--word-fill", "110%");
            }
            const futureStart = currentWordIdx >= 0 ? currentWordIdx + 1 : completedCount;
            for (let i = futureStart; i < numWords; i++) {
              wordEls[i].style.setProperty("--word-fill", "-10%");
            }
          }

          // For the single actively singing word, update only its fill percentage (1 DOM update per frame!)
          if (currentWordIdx >= 0 && currentWordIdx < numWords) {
            const activeWord = activeLine.words[currentWordIdx];
            const dur = Math.max(0.04, activeWord.end - activeWord.start);
            const pct = Math.max(0, Math.min(1, (effectiveTime - activeWord.start) / dur));
            const fillPct = pct * 106 - 3;
            wordEls[currentWordIdx].style.setProperty("--word-fill", `${fillPct.toFixed(1)}%`);
          }
        }

        // Check if we entered an instrumental interlude after the vocal part of the active line
        if (
          activeLine.hasInterludeAfter &&
          effectiveTime >= activeLine.interludeStart &&
          effectiveTime < activeLine.interludeEnd
        ) {
          nextInterlude = nextActive;
          const dur = Math.max(0.5, activeLine.interludeEnd - activeLine.interludeStart);
          const ratio = (effectiveTime - activeLine.interludeStart) / dur;
          updateDotsElement(interludeDotsRefs.current.get(nextActive) || null, ratio);
        }
      }

      if (nextInterlude !== interludeIndexRef.current) {
        interludeIndexRef.current = nextInterlude;
        setInterludeIndex(nextInterlude);
      }

      if (!cancelled && (isPlaying || isAutoScrollingRef.current)) {
        rafId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      cancelled = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [
    enrichedLines,
    isPlaying,
    effectiveSyncOffset,
    getPreciseTime,
    setLineWordsState,
    updateDotsElement,
    computeTargetScrollTop,
    startSmoothScrollTo,
  ]);

  // Pause auto-scroll temporarily when user scrolls manually to read ahead/behind
  const handleUserScrollInteraction = useCallback(() => {
    const container = containerRef.current;
    if (container) {
      currentScrollTopRef.current = container.scrollTop;
    }
    isAutoScrollingRef.current = false;
    isUserScrollingRef.current = true;
    setIsUserScrolling(true);
    if (userScrollTimerRef.current) clearTimeout(userScrollTimerRef.current);
    userScrollTimerRef.current = setTimeout(() => {
      isUserScrollingRef.current = false;
      setIsUserScrolling(false);
      if (containerRef.current && activeIndexRef.current >= 0) {
        const target = computeTargetScrollTop(activeIndexRef.current);
        startSmoothScrollTo(target);
      }
    }, 3500);
  }, [computeTargetScrollTop, startSmoothScrollTo]);

  useEffect(
    () => () => {
      if (userScrollTimerRef.current) clearTimeout(userScrollTimerRef.current);
    },
    []
  );

  const handleLineClick = useCallback(
    (lineTime: number, idx: number) => {
      isUserScrollingRef.current = false;
      setIsUserScrolling(false);
      if (userScrollTimerRef.current) clearTimeout(userScrollTimerRef.current);
      lastEffectiveTimeRef.current = lineTime;
      const newTarget = computeTargetScrollTop(idx);
      startSmoothScrollTo(newTarget);
      seek(Math.max(0, lineTime - effectiveSyncOffset + 0.02));
    },
    [seek, effectiveSyncOffset, computeTargetScrollTop, startSmoothScrollTo]
  );

  const registerLineRef = useCallback((idx: number, el: HTMLDivElement | null) => {
    lineRefs.current[idx] = el;
  }, []);

  const registerInterludeRef = useCallback((idx: number, el: HTMLDivElement | null) => {
    if (el) interludeDotsRefs.current.set(idx, el);
    else interludeDotsRefs.current.delete(idx);
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full animate-fade-in">
        <Loader2 className="animate-spin text-primary" size={28} />
      </div>
    );
  }

  if (!data?.found) {
    return (
      <div
        className="flex flex-col items-center justify-center h-full text-center gap-3 px-4 animate-fade-in"
        data-testid="lyrics-none"
      >
        <Music4 size={40} className="text-white/40" />
        <p className="text-white/80 font-semibold font-apple-lyrics">
          Lyrics not available for this track
        </p>
        <p className="text-xs text-white/50 max-w-xs font-apple-lyrics">
          We couldn't find lyrics from our providers. Try a different song or check back later.
        </p>
      </div>
    );
  }

  if (enrichedLines.length === 0) {
    return (
      <div
        ref={containerRef}
        className="h-full overflow-y-auto scrollbar-hide am-lyrics-mask px-6 sm:px-10 py-20 animate-fade-in"
        data-testid="lyrics-plain"
      >
        {data.plain.split("\n").map((line, i) => (
          <p
            key={i}
            className="font-apple-lyrics text-2xl md:text-3xl font-extrabold text-white/80 leading-relaxed py-2.5 tracking-[-0.025em]"
          >
            {line || "\u00A0"}
          </p>
        ))}
      </div>
    );
  }

  return (
    <div
      className="h-full w-full relative overflow-hidden select-none am-lyrics-mask"
      data-testid="lyrics-synced"
    >
      {/* Apple Music & Videoke Scrollable Lyrics Viewport */}
      <div
        ref={containerRef}
        onWheel={handleUserScrollInteraction}
        onTouchMove={handleUserScrollInteraction}
        className="h-full w-full overflow-y-auto scrollbar-hide touch-pan-y overscroll-contain px-5 sm:px-10 lg:px-14 pt-[18vh] pb-[58vh]"
      >
        <div className="flex flex-col gap-4 sm:gap-5 lg:gap-6 w-full max-w-3xl">
          {/* Musical Intro 3-Dot Countdown (constant height to prevent layout shift when Line 0 starts) */}
          {enrichedLines[0]?.startTime >= 2.0 && (
            <div
              ref={introDotsRef}
              onClick={() => handleLineClick(Math.max(0, enrichedLines[0].startTime - 0.3), 0)}
              className={`flex items-center gap-3 h-10 py-2 cursor-pointer origin-left transition-opacity duration-300 ${
                activeIndex === -1
                  ? "opacity-100"
                  : "opacity-0 pointer-events-none"
              }`}
              title="Skip intro"
            >
              <span
                data-am-dot
                className="w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full bg-white shadow-[0_0_14px_rgba(255,255,255,0.75)] transition-transform duration-150"
              />
              <span
                data-am-dot
                className="w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full bg-white shadow-[0_0_14px_rgba(255,255,255,0.75)] transition-transform duration-150"
              />
              <span
                data-am-dot
                className="w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full bg-white shadow-[0_0_14px_rgba(255,255,255,0.75)] transition-transform duration-150"
              />
            </div>
          )}

          {/* Synchronized Lyric Lines */}
          {enrichedLines.map((line, idx) => {
            const isActive = idx === activeIndex;
            const isPast = activeIndex > idx;
            const isJustPassed = activeIndex >= 0 && idx === activeIndex - 1;
            const showInterludeAfter = line.hasInterludeAfter && interludeIndex === idx;

            return (
              <LyricLineItem
                key={`${idx}-${line.startTime}`}
                line={line}
                index={idx}
                isActive={isActive}
                isPast={isPast}
                isJustPassed={isJustPassed}
                isUserScrolling={isUserScrolling}
                onLineClick={handleLineClick}
                showInterludeAfter={showInterludeAfter}
                onInterludeClick={handleLineClick}
                registerLineRef={registerLineRef}
                registerInterludeRef={registerInterludeRef}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default Lyrics;
