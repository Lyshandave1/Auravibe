import { useEffect, useState, useRef } from "react";
import { api } from "@/lib/api";
import { usePlayer } from "@/context/PlayerContext";
import { Loader2, Music4 } from "lucide-react";

export function Lyrics({ song }) {
  const { progress, seek } = usePlayer();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const activeRef = useRef(null);
  const containerRef = useRef(null);

  useEffect(() => {
    if (!song) return;
    setLoading(true);
    setData(null);
    let alive = true;
    api.get("/lyrics", {
      params: {
        title: song.title,
        artist: song.artist,
        duration: song.duration || 0,
        source: song.source || "",
        source_id: song.providerId || song.id || "",
      },
    })
      .then((r) => { if (alive) setData(r.data); })
      .catch(() => { if (alive) setData({ found: false, synced: [], plain: "", source: "error" }); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [song?.id]); // eslint-disable-line

  const synced = data?.synced || [];
  let activeIndex = -1;

  if (synced.length > 0) {
    const firstLyricsStart = synced[0]?.t || 0;
    // Kung nasa intro pa bago magsimula ang boses, manatili sa intro state (-1) na may bouncing dots (...)
    if (progress < firstLyricsStart) {
      activeIndex = -1;
    } else {
      for (let i = 0; i < synced.length; i++) {
        const currentTime = synced[i]?.t || 0;
        const nextTime = synced[i + 1]?.t ?? Number.POSITIVE_INFINITY;

        if (progress >= currentTime && progress < nextTime) {
          activeIndex = i;
          break;
        }
      }

      if (activeIndex === -1 && progress >= (synced[synced.length - 1]?.t || 0)) {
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
    return <div className="flex items-center justify-center h-full"><Loader2 className="animate-spin text-primary" size={28} /></div>;
  }

  if (!data?.found) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center gap-3 px-4" data-testid="lyrics-none">
        <Music4 size={40} className="text-white/40" />
        <p className="text-white/80 font-semibold font-apple-lyrics">Lyrics not available for this track</p>
        <p className="text-xs text-white/50 max-w-xs font-apple-lyrics">We couldn't find lyrics from our providers. Try a different song or check back later.</p>
      </div>
    );
  }

  if (synced.length === 0) {
    return (
      <div ref={containerRef} className="h-full overflow-y-auto scrollbar-hide px-6 py-16" data-testid="lyrics-plain">
        {data.plain.split("\n").map((line, i) => (
          <p key={i} className="font-apple-lyrics text-2xl md:text-3xl font-extrabold text-white/80 leading-relaxed py-2.5 tracking-[-0.025em]">{line || "\u00A0"}</p>
        ))}
      </div>
    );
  }

  // Exact Apple Music reference: 2-Line Stanza Layout (Active Line + Next Line)
  const isIntro = activeIndex === -1;
  const activeLine = isIntro ? null : synced[activeIndex];
  const nextLine = isIntro ? synced[0] : synced[activeIndex + 1];

  return (
    <div
      className="h-full w-full flex flex-col justify-center items-start px-7 sm:px-10 lg:px-14 pr-7 sm:pr-8 lg:pr-14 overflow-hidden select-none"
      data-testid="lyrics-synced"
    >
      <div className="flex flex-col gap-6 sm:gap-10 lg:gap-16 w-full max-w-3xl -mt-28 sm:-mt-16 lg:mt-0">
        {/* Intro Instrumental Indicator (...) tulad ng Apple Music */}
        {isIntro && (
          <div className="flex items-center gap-3 py-4 sm:py-5">
            <span className="w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full bg-white/80 shadow-[0_0_12px_rgba(255,255,255,0.6)] animate-bounce [animation-delay:-0.3s]" />
            <span className="w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full bg-white/80 shadow-[0_0_12px_rgba(255,255,255,0.6)] animate-bounce [animation-delay:-0.15s]" />
            <span className="w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full bg-white/80 shadow-[0_0_12px_rgba(255,255,255,0.6)] animate-bounce" />
          </div>
        )}

        {/* Active Line (Apple Music Rounded Typography, Solid White, Bold, Glowing) */}
        {activeLine && (
          <p
            key={`active-${activeIndex}`}
            onClick={() => seek(activeLine.t + 0.05)}
            className="font-apple-lyrics text-[1.95rem] xs:text-3xl sm:text-4xl lg:text-[3.5rem] font-black text-white tracking-[-0.03em] leading-[1.22] sm:leading-[1.32] cursor-pointer origin-left transition-all duration-500 [transition-timing-function:cubic-bezier(0.2,0.9,0.3,1)] drop-shadow-[0_2px_14px_rgba(255,255,255,0.22)] drop-shadow-[0_4px_28px_rgba(0,0,0,0.6)]"
          >
            {activeLine.text}
          </p>
        )}

        {/* Next Line (Dimmed, Apple Music Signature Depth-of-Field Blur & Opacity) */}
        {nextLine && (
          <p
            key={`next-${isIntro ? 0 : activeIndex + 1}`}
            onClick={() => seek(nextLine.t + 0.05)}
            className="font-apple-lyrics text-xl xs:text-2xl sm:text-3xl lg:text-[2.95rem] font-extrabold text-white/35 tracking-[-0.03em] leading-[1.26] sm:leading-[1.36] cursor-pointer origin-left transition-all duration-500 [transition-timing-function:cubic-bezier(0.2,0.9,0.3,1)] hover:text-white/70 hover:blur-0 blur-[1px]"
          >
            {nextLine.text}
          </p>
        )}
      </div>
    </div>
  );
}
