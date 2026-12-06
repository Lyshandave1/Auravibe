import React, { useEffect, useState, useRef } from "react";
import { api } from "@/lib/api";
import { usePlayer } from "@/context/PlayerContext";
import { Loader2, Music4 } from "lucide-react";
import { Song, LyricsResponse } from "@/types/api";

export interface LyricsProps {
  song: Song | null;
}

export function Lyrics({ song }: LyricsProps) {
  const { progress, seek } = usePlayer();
  const [data, setData] = useState<LyricsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const activeRef = useRef<HTMLParagraphElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!song) return;
    setLoading(true);
    setData(null);
    let alive = true;

    api
      .get<LyricsResponse>("/lyrics", {
        params: {
          title: song.title,
          artist: song.artist,
          duration: song.duration || 0,
          source: song.source || "",
          source_id: song.providerId || song.id || "",
        },
      })
      .then((r) => {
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

  const synced = data?.synced || [];
  let activeIndex = -1;

  // Add 0.15s human visual anticipation lead time for seamless real-time synchronization
  const effectiveProgress = progress + 0.15;

  if (synced.length > 0) {
    const firstLyricsStart = (synced[0] as any)?.t ?? synced[0]?.time ?? 0;
    if (effectiveProgress < firstLyricsStart) {
      activeIndex = -1;
    } else {
      for (let i = 0; i < synced.length; i++) {
        const currentTime = (synced[i] as any)?.t ?? synced[i]?.time ?? 0;
        const nextTime =
          (synced[i + 1] as any)?.t ?? synced[i + 1]?.time ?? Number.POSITIVE_INFINITY;

        if (effectiveProgress >= currentTime && effectiveProgress < nextTime) {
          activeIndex = i;
          break;
        }
      }

      if (
        activeIndex === -1 &&
        effectiveProgress >=
          ((synced[synced.length - 1] as any)?.t ?? synced[synced.length - 1]?.time ?? 0)
      ) {
        activeIndex = synced.length - 1;
      }
    }
  }

  useEffect(() => {
    if (activeRef.current && containerRef.current) {
      activeRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [activeIndex]);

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

  if (synced.length === 0) {
    return (
      <div
        ref={containerRef}
        className="h-full overflow-y-auto scrollbar-hide px-6 py-16 animate-fade-in"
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

  const isIntro = activeIndex === -1;
  const activeLine = isIntro ? null : synced[activeIndex];
  const nextLine = isIntro ? synced[0] : synced[activeIndex + 1];

  return (
    <div
      className="h-full w-full flex flex-col justify-center items-start px-7 sm:px-10 lg:px-14 pr-7 sm:pr-8 lg:pr-14 overflow-hidden select-none relative"
      data-testid="lyrics-synced"
    >
      <div className="flex flex-col gap-6 sm:gap-10 lg:gap-14 w-full max-w-3xl animate-fade-in">
        {isIntro && (
          <div
            onClick={() =>
              seek(Math.max(0, (((synced[0] as any)?.t ?? synced[0]?.time ?? 0) - 0.5)))
            }
            className="flex items-center gap-3 py-4 sm:py-5 cursor-pointer group"
            title="Skip intro"
          >
            <span className="w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full bg-white/80 shadow-[0_0_12px_rgba(255,255,255,0.6)] group-hover:bg-white animate-bounce [animation-delay:-0.3s]" />
            <span className="w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full bg-white/80 shadow-[0_0_12px_rgba(255,255,255,0.6)] group-hover:bg-white animate-bounce [animation-delay:-0.15s]" />
            <span className="w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full bg-white/80 shadow-[0_0_12px_rgba(255,255,255,0.6)] group-hover:bg-white animate-bounce" />
          </div>
        )}

        {activeLine && (
          <p
            key={`active-${activeIndex}`}
            onClick={() => seek(((activeLine as any).t ?? activeLine.time) + 0.05)}
            className="font-apple-lyrics text-[1.95rem] xs:text-3xl sm:text-4xl lg:text-[3.5rem] font-black text-white tracking-[-0.03em] leading-[1.22] sm:leading-[1.32] cursor-pointer origin-left transition-all duration-500 [transition-timing-function:cubic-bezier(0.2,0.9,0.3,1)] drop-shadow-[0_2px_14px_rgba(255,255,255,0.22)] drop-shadow-[0_4px_28px_rgba(0,0,0,0.6)]"
          >
            {activeLine.text}
          </p>
        )}

        {nextLine && (
          <p
            key={`next-${isIntro ? 0 : activeIndex + 1}`}
            onClick={() => seek(((nextLine as any).t ?? nextLine.time) + 0.05)}
            className="font-apple-lyrics text-xl xs:text-2xl sm:text-3xl lg:text-[2.95rem] font-extrabold text-white/40 tracking-[-0.03em] leading-[1.26] sm:leading-[1.36] cursor-pointer origin-left transition-all duration-300 hover:text-white/75"
          >
            {nextLine.text}
          </p>
        )}
      </div>
    </div>
  );
}
