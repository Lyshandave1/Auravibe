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

function estimateWordWeight(word: string): { weight: number; pauseAfter: number } {
  const clean = word.replace(/[^a-zA-Z0-9\u00C0-\u024F]/g, "");
  const vowelClusters = clean.match(/[aeiouyAEIOUY\u00C0-\u024F]+/g);
  const syllables = vowelClusters ? vowelClusters.length : Math.max(1, Math.ceil(clean.length / 3));
  const charBonus = Math.min(2.2, clean.length * 0.14);
  let pauseAfter = 0;
  if (/[,;]$/.test(word)) pauseAfter = 0.22;
  else if (/[.!?…—–-]$/.test(word)) pauseAfter = 0.34;
  return {
    weight: Math.max(0.75, syllables * 0.75 + charBonus),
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

    // 1. If Enhanced LRC word timestamps are present, use exact word timings
    if (line.words && line.words.length > 0) {
      const exactWords: ComputedWord[] = line.words.map((w, wIdx) => {
        const wStart = Math.max(startTime, Number(w.time ?? startTime));
        const nextWStart =
          wIdx + 1 < line.words!.length
            ? Number(line.words![wIdx + 1].time ?? wStart + 0.3)
            : Math.min(nextLineTime, wStart + 0.65);
        const wEnd = w.endTime ? Math.min(nextLineTime, w.endTime) : Math.max(wStart + 0.08, nextWStart);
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

    // 2. Smart Vocal Cadence & Syllable Bounding for line-level LRC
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

    const metrics = tokens.map(estimateWordWeight);
    const totalWeight = metrics.reduce((acc, m) => acc + m.weight, 0);
    const totalPauses = metrics.reduce((acc, m, i) => (i < metrics.length - 1 ? acc + m.pauseAfter : acc), 0);

    // Estimate realistic singing duration so long instrumental breaks don't stretch words in slow-motion
    const naturalVocalDur = Math.max(1.0, Math.min(6.4, totalWeight * 0.25 + totalPauses));
    const maxAllowedWindow = Math.max(0.22, rawGap - 0.12);
    const vocalDuration =
      rawGap > naturalVocalDur + 1.8
        ? naturalVocalDur
        : Math.min(maxAllowedWindow, Math.max(naturalVocalDur * 0.72, rawGap * 0.88));

    const vocalEndTime = startTime + vocalDuration;
    const effectivePauseScale =
      totalPauses > 0 && vocalDuration > totalPauses * 1.6 ? 1 : (vocalDuration * 0.2) / Math.max(0.1, totalPauses);
    const activeSingPool = Math.max(0.15, vocalDuration - totalPauses * effectivePauseScale);

    let cursor = startTime;
    const computedWords: ComputedWord[] = tokens.map((token, tIdx) => {
      const m = metrics[tIdx];
      const dur = (m.weight / Math.max(0.1, totalWeight)) * activeSingPool;
      const wStart = cursor;
      const wEnd = wStart + Math.max(0.06, dur);
      const pause = tIdx < tokens.length - 1 ? m.pauseAfter * effectivePauseScale : 0;
      cursor = wEnd + pause;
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

function getLyricsCacheKey(song?: Song | null): string {
  if (!song) return "";
  return `${song.id || ""}::${(song.title || "").toLowerCase()}::${(song.artist || "").toLowerCase()}`;
}

export function Lyrics({ song }: LyricsProps) {
  const { progress, duration, actualDuration, isPlaying, seek, getPreciseTime, queue, currentIndex } = usePlayer();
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
  const scrollInitializedRef = useRef<boolean>(false);
  const lastFetchedDurRef = useRef<number>(0);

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

    api
      .get<LyricsResponse>("/lyrics", {
        params: {
          title: song.title,
          artist: song.artist,
          duration: initDur,
          source: song.source || "",
          source_id: song.providerId || song.id || "",
        },
      })
      .then((r) => {
        if (cacheKey && r.data) {
          lyricsMemoryCache.set(cacheKey, r.data);
        }
        if (alive) setData(r.data);
      })
      .catch(() => {
        if (alive) setData({ found: false, synced: [], plain: "", source: "error" });
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [song?.id]); // eslint-disable-line

  // Pre-fetch lyrics in the background for upcoming & previous tracks in queue for 0ms skip
  useEffect(() => {
    if (!queue || queue.length === 0 || currentIndex < 0) return;
    const offsets = [1, 2, 3, -1];
    const timer = setTimeout(() => {
      offsets.forEach((offset) => {
        const nextIdx = (currentIndex + offset + queue.length) % queue.length;
        const candidate = queue[nextIdx];
        if (!candidate || candidate.id === song?.id) return;
        const key = getLyricsCacheKey(candidate);
        if (!key || lyricsMemoryCache.has(key)) return;
        api
          .get<LyricsResponse>("/lyrics", {
            params: {
              title: candidate.title,
              artist: candidate.artist,
              duration: Math.round(candidate.duration || 0),
              source: candidate.source || "",
              source_id: candidate.providerId || candidate.id || "",
            },
          })
          .then((r) => {
            if (r.data) lyricsMemoryCache.set(key, r.data);
          })
          .catch(() => {});
      });
    }, 150);
    return () => clearTimeout(timer);
  }, [currentIndex, queue, song?.id]);

  // If the actual playing audio duration differs by >= 2s from initial metadata duration,
  // re-query /lyrics with actualDuration so we pick the LRC version timed to this exact audio cut
  useEffect(() => {
    if (!song || !actualDuration || actualDuration <= 0) return;
    const roundedActual = Math.round(actualDuration);
    if (
      lastFetchedDurRef.current > 0 &&
      Math.abs(roundedActual - lastFetchedDurRef.current) >= 2
    ) {
      lastFetchedDurRef.current = roundedActual;
      let alive = true;
      const cacheKey = getLyricsCacheKey(song);
      api
        .get<LyricsResponse>("/lyrics", {
          params: {
            title: song.title,
            artist: song.artist,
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
  }, [song, actualDuration]);

  const synced = useMemo(() => data?.synced || [], [data?.synced]);
  const enrichedLines = useMemo(
    () => buildEnrichedLines(synced, actualDuration || duration || song?.duration || 0),
    [synced, actualDuration, duration, song?.duration]
  );

  // Smart Auto-Offset: if the playing video is 1.5s–12s longer than the LRC track duration (e.g. MV intro),
  // automatically shift lyrics timing when the user hasn't set a manual override
  const autoOffset = useMemo(() => {
    if (!actualDuration || actualDuration <= 0 || synced.length === 0) return 0;
    const lrcDur =
      Number(data?.lrcDuration) || Number((synced[0] as any)?.lrcDuration) || 0;
    if (lrcDur <= 0) return 0;
    const diff = actualDuration - lrcDur;
    if (diff >= 1.5 && diff <= 12) {
      return Math.round((lrcDur - actualDuration) * 10) / 10;
    }
    return 0;
  }, [actualDuration, data?.lrcDuration, synced]);

  const effectiveSyncOffset = autoOffset;

  // Helper to paint 3-dot Apple Music instrumental countdown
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

  // Helper to set all words on a line to completed (past) or un-sung (future) without DOM remounting
  const setLineWordsState = useCallback((lineIdx: number, mode: "past" | "future") => {
    const lineEl = lineRefs.current[lineIdx];
    if (!lineEl) return;
    const wordEls = lineEl.querySelectorAll<HTMLSpanElement>(".am-word");
    const fill = mode === "past" ? "110%" : "-10%";
    wordEls.forEach((wEl) => {
      wEl.style.setProperty("--word-fill", fill);
      wEl.style.setProperty("--word-lift", "0px");
      wEl.style.setProperty("--word-scale", "1");
      wEl.style.setProperty("--word-glow", "0");
    });
  }, []);

  // Recompute target scroll position so the active line sits cleanly near the top (~20%)
  const computeTargetScrollTop = useCallback((targetLineIdx: number) => {
    const container = containerRef.current;
    if (!container) return 0;

    const targetEl =
      targetLineIdx >= 0
        ? lineRefs.current[targetLineIdx]
        : introDotsRef.current || lineRefs.current[0];

    if (!targetEl) return 0;

    const containerHeight = container.clientHeight;
    // Anchor at ~20% from the top of the viewport so finished lines above immediately scroll out and fade to 0
    return Math.max(0, targetEl.offsetTop - containerHeight * 0.2);
  }, []);

  // 60fps High-Precision Apple Music Sing Synchronization + Spring Scroll Loop
  useEffect(() => {
    if (enrichedLines.length === 0) return;

    let rafId: number | null = null;
    let lastPerf = typeof performance !== "undefined" ? performance.now() : Date.now();

    const tick = () => {
      const nowPerf = typeof performance !== "undefined" ? performance.now() : Date.now();
      const dt = Math.min(0.064, Math.max(0.004, (nowPerf - lastPerf) / 1000));
      lastPerf = nowPerf;

      const rawTime = getPreciseTime ? getPreciseTime() : progress;
      const effectiveTime = rawTime + effectiveSyncOffset + 0.05;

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

      // If active line changed, update previous and new line states without unmounting spans
      if (nextActive !== activeIndexRef.current) {
        const prevIdx = activeIndexRef.current;
        if (prevIdx >= 0) {
          // Ensure all lines before nextActive are marked past and all lines after are marked future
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

        // Update spring scroll target
        const newTarget = computeTargetScrollTop(nextActive);
        targetScrollTopRef.current = newTarget;
        if (!scrollInitializedRef.current && containerRef.current) {
          scrollInitializedRef.current = true;
          currentScrollTopRef.current = newTarget;
          containerRef.current.scrollTop = newTarget;
        }
      } else if (!scrollInitializedRef.current && containerRef.current) {
        const initTarget = computeTargetScrollTop(nextActive);
        targetScrollTopRef.current = initTarget;
        currentScrollTopRef.current = initTarget;
        containerRef.current.scrollTop = initTarget;
        scrollInitializedRef.current = true;
      }

      // Update 60fps word-by-word sweep for the active line
      if (nextActive >= 0) {
        const activeLine = enrichedLines[nextActive];
        const lineEl = lineRefs.current[nextActive];
        if (lineEl && activeLine.words.length > 0) {
          const wordEls = lineEl.querySelectorAll<HTMLSpanElement>(".am-word");
          for (let w = 0; w < activeLine.words.length; w++) {
            const word = activeLine.words[w];
            const wEl = wordEls[w];
            if (!wEl) continue;

            if (effectiveTime <= word.start) {
              wEl.style.setProperty("--word-fill", "-10%");
              wEl.style.setProperty("--word-lift", "0px");
              wEl.style.setProperty("--word-scale", "1");
              wEl.style.setProperty("--word-glow", "0");
            } else if (effectiveTime >= word.end) {
              wEl.style.setProperty("--word-fill", "110%");
              wEl.style.setProperty("--word-lift", "-0.8px");
              wEl.style.setProperty("--word-scale", "1");
              wEl.style.setProperty("--word-glow", "0.14");
            } else {
              const pct = (effectiveTime - word.start) / Math.max(0.04, word.end - word.start);
              const fillPct = pct * 116 - 8;
              const arc = Math.sin(pct * Math.PI);
              const lift = -2.2 * arc;
              const scale = 1 + 0.018 * arc;
              const glow = 0.38 * arc;
              wEl.style.setProperty("--word-fill", `${fillPct.toFixed(1)}%`);
              wEl.style.setProperty("--word-lift", `${lift.toFixed(2)}px`);
              wEl.style.setProperty("--word-scale", scale.toFixed(4));
              wEl.style.setProperty("--word-glow", glow.toFixed(3));
            }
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

      // 60fps Critically-Damped Spring Scroll (butter-smooth glide with zero stutter)
      const container = containerRef.current;
      let needsMoreScroll = false;
      if (container && !isUserScrollingRef.current) {
        // Re-verify target in case container resized
        targetScrollTopRef.current = computeTargetScrollTop(activeIndexRef.current);
        const diff = targetScrollTopRef.current - currentScrollTopRef.current;
        if (Math.abs(diff) > 0.35) {
          const factor = 1 - Math.exp(-7.2 * dt);
          currentScrollTopRef.current += diff * factor;
          container.scrollTop = currentScrollTopRef.current;
          needsMoreScroll = true;
        } else if (Math.abs(diff) > 0.01) {
          currentScrollTopRef.current = targetScrollTopRef.current;
          container.scrollTop = targetScrollTopRef.current;
        }
      }

      if (isPlaying || needsMoreScroll) {
        rafId = requestAnimationFrame(tick);
      }
    };

    tick();
    rafId = requestAnimationFrame(tick);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [
    enrichedLines,
    isPlaying,
    progress,
    effectiveSyncOffset,
    getPreciseTime,
    setLineWordsState,
    updateDotsElement,
    computeTargetScrollTop,
  ]);

  // Pause auto-scroll temporarily when user scrolls manually to read ahead/behind
  const handleUserScrollInteraction = useCallback(() => {
    const container = containerRef.current;
    if (container) {
      currentScrollTopRef.current = container.scrollTop;
    }
    isUserScrollingRef.current = true;
    setIsUserScrolling(true);
    if (userScrollTimerRef.current) clearTimeout(userScrollTimerRef.current);
    userScrollTimerRef.current = setTimeout(() => {
      if (containerRef.current) {
        currentScrollTopRef.current = containerRef.current.scrollTop;
      }
      isUserScrollingRef.current = false;
      setIsUserScrolling(false);
    }, 3500);
  }, []);

  useEffect(
    () => () => {
      if (userScrollTimerRef.current) clearTimeout(userScrollTimerRef.current);
    },
    []
  );

  const handleLineClick = useCallback(
    (lineTime: number, idx: number) => {
      if (containerRef.current) {
        currentScrollTopRef.current = containerRef.current.scrollTop;
      }
      isUserScrollingRef.current = false;
      setIsUserScrolling(false);
      if (userScrollTimerRef.current) clearTimeout(userScrollTimerRef.current);
      targetScrollTopRef.current = computeTargetScrollTop(idx);
      seek(Math.max(0, lineTime - effectiveSyncOffset + 0.02));
    },
    [seek, effectiveSyncOffset, computeTargetScrollTop]
  );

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
      className="h-full w-full relative overflow-hidden select-none"
      data-testid="lyrics-synced"
    >
      {/* Apple Music Sing Scrollable Lyrics Viewport */}
      <div
        ref={containerRef}
        onWheel={handleUserScrollInteraction}
        onTouchMove={handleUserScrollInteraction}
        className="h-full w-full overflow-y-auto scrollbar-hide am-lyrics-mask px-6 sm:px-10 lg:px-14 pt-[20vh] pb-[62vh]"
      >
        <div className="flex flex-col gap-4 sm:gap-5 lg:gap-6 w-full max-w-3xl">
          {/* Musical Intro 3-Dot Countdown */}
          {enrichedLines[0]?.startTime >= 2.0 && (
            <div
              ref={introDotsRef}
              onClick={() => handleLineClick(Math.max(0, enrichedLines[0].startTime - 0.3), 0)}
              className={`flex items-center gap-3 py-2 cursor-pointer origin-left transition-all duration-500 ${
                activeIndex === -1
                  ? "opacity-100 scale-100 h-10"
                  : "opacity-0 scale-75 h-0 overflow-hidden py-0 pointer-events-none"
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

          {/* Synchronized Lyric Lines (Persistent Word Spans + Pure GPU Scaling) */}
          {enrichedLines.map((line, idx) => {
            const isActive = idx === activeIndex;
            const isPast = activeIndex > idx;
            const distance = activeIndex === -1 ? idx + 1 : Math.abs(idx - activeIndex);

            // Subtle wave stagger for upcoming lines
            const waveDelayMs = isUserScrolling || isPast ? 0 : Math.min(5, distance) * 14;

            let blurPx = 0;
            let opacity = 1;
            let scale = 1;
            let translateY = 0;

            if (isUserScrolling) {
              // When browsing manually, show all lines clearly so user can read & click any line
              blurPx = 0;
              opacity = isActive ? 1 : 0.78;
              scale = isActive ? 1 : 0.88;
              translateY = 0;
            } else if (isPast) {
              // Finished lines immediately glide up and vanish so they don't clutter above the active line
              blurPx = 7;
              opacity = 0;
              scale = 0.85;
              translateY = -14;
            } else if (!isActive) {
              // Upcoming lines below active line
              scale = 0.86;
              translateY = 0;
              if (distance === 1) {
                blurPx = 0.6;
                opacity = 0.95; // Seamless match with un-sung .am-word alpha (0.38)
              } else if (distance === 2) {
                blurPx = 1.6;
                opacity = 0.72;
              } else if (distance === 3) {
                blurPx = 2.6;
                opacity = 0.48;
              } else {
                blurPx = 3.6;
                opacity = 0.28;
              }
            }

            const showInterludeAfter = line.hasInterludeAfter && interludeIndex === idx;

            return (
              <React.Fragment key={`${idx}-${line.startTime}`}>
                <div
                  ref={(el) => {
                    lineRefs.current[idx] = el;
                  }}
                  onClick={() => handleLineClick(line.startTime, idx)}
                  style={{
                    opacity,
                    filter: blurPx > 0 ? `blur(${blurPx}px)` : "none",
                    transform: `translate3d(0, ${translateY}px, 0) scale(${scale})`,
                    transitionDelay: `${waveDelayMs}ms`,
                    pointerEvents: isPast && !isUserScrolling ? "none" : "auto",
                  }}
                  className="am-lyric-line origin-left cursor-pointer rounded-2xl py-1 -mx-2 px-2 hover:opacity-100 hover:!filter-none font-apple-lyrics text-[1.75rem] xs:text-[2rem] sm:text-[2.45rem] lg:text-[2.85rem] font-black tracking-[-0.03em] leading-[1.22] sm:leading-[1.26]"
                >
                  {line.words.map((w, wIdx) => (
                    <React.Fragment key={wIdx}>
                      <span
                        className="am-word"
                        style={
                          {
                            "--word-fill": isPast ? "110%" : "-10%",
                            "--word-lift": "0px",
                            "--word-scale": "1",
                            "--word-glow": "0",
                          } as React.CSSProperties
                        }
                      >
                        {w.text}
                      </span>
                      {wIdx < line.words.length - 1 ? " " : ""}
                    </React.Fragment>
                  ))}
                </div>

                {/* Mid-Song 3-Dot Instrumental Interlude */}
                {line.hasInterludeAfter && (
                  <div
                    ref={(el) => {
                      if (el) interludeDotsRefs.current.set(idx, el);
                      else interludeDotsRefs.current.delete(idx);
                    }}
                    onClick={() =>
                      handleLineClick(Math.max(0, line.nextLineTime - 0.3), idx + 1)
                    }
                    className={`flex items-center gap-3 origin-left cursor-pointer transition-all duration-500 ${
                      showInterludeAfter
                        ? "opacity-100 scale-100 h-9 py-1"
                        : "opacity-0 scale-75 h-0 overflow-hidden py-0 pointer-events-none"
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
          })}
        </div>
      </div>
    </div>
  );
}
