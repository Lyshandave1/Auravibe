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
    api.get("/lyrics", { params: { title: song.title, artist: song.artist, duration: song.duration || 0 } })
      .then((r) => { if (alive) setData(r.data); })
      .catch(() => { if (alive) setData({ found: false, synced: [], plain: "", source: "error" }); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [song?.id]); // eslint-disable-line

  const synced = data?.synced || [];
  const EARLY_TRIGGER = 0.35;
  let activeIndex = 0;

  if (synced.length > 0) {
    const firstLyricsStart = synced[0]?.t || 0;
    if (progress < firstLyricsStart - EARLY_TRIGGER) {
      activeIndex = 0;
    } else {
      for (let i = 0; i < synced.length; i++) {
        const currentTime = synced[i]?.t || 0;
        const nextTime = synced[i + 1]?.t ?? Number.POSITIVE_INFINITY;

        if (progress >= currentTime - EARLY_TRIGGER && progress < nextTime - EARLY_TRIGGER) {
          activeIndex = i;
          break;
        }
      }

      if (activeIndex === 0 && progress >= (synced[synced.length - 1]?.t || 0) - EARLY_TRIGGER) {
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
        <p className="text-white/80 font-semibold">Lyrics not available for this track</p>
        <p className="text-xs text-white/50 max-w-xs">We couldn't find lyrics from our providers. Try a different song or check back later.</p>
      </div>
    );
  }

  if (synced.length === 0) {
    return (
      <div ref={containerRef} className="h-full overflow-y-auto scrollbar-hide px-6 py-16" data-testid="lyrics-plain">
        {data.plain.split("\n").map((line, i) => (
          <p key={i} className="text-2xl md:text-3xl font-semibold text-white/70 leading-relaxed py-2.5">{line || "\u00A0"}</p>
        ))}
      </div>
    );
  }

  // Exact Apple Music reference: 2-Line Stanza Layout (Active Line + Next Line)
  const activeLine = synced[activeIndex];
  const nextLine = synced[activeIndex + 1];

  return (
    <div
      className="h-full w-full flex flex-col justify-center items-start px-6 lg:px-14 overflow-hidden select-none"
      data-testid="lyrics-synced"
    >
      <div className="flex flex-col gap-14 lg:gap-16 w-full max-w-3xl">
        {/* Active Line (Solid White, Bold, Glowing) */}
        {activeLine && (
          <p
            key={`active-${activeIndex}`}
            onClick={() => seek(activeLine.t + 0.05)}
            className="text-4xl sm:text-5xl lg:text-[3.4rem] font-black text-white tracking-tight leading-[1.42] cursor-pointer origin-left transition-all duration-700 [transition-timing-function:cubic-bezier(0.16,1,0.3,1)] drop-shadow-[0_4px_24px_rgba(0,0,0,0.3)]"
          >
            {activeLine.text}
          </p>
        )}

        {/* Next Line (Dimmed, Apple Music Soft Blur & Opacity) */}
        {nextLine && (
          <p
            key={`next-${activeIndex + 1}`}
            onClick={() => seek(nextLine.t + 0.05)}
            className="text-3xl sm:text-4xl lg:text-[3.0rem] font-extrabold text-white/40 tracking-tight leading-[1.45] cursor-pointer origin-left transition-all duration-700 [transition-timing-function:cubic-bezier(0.16,1,0.3,1)] hover:text-white/60 blur-[0.4px]"
          >
            {nextLine.text}
          </p>
        )}
      </div>
    </div>
  );
}
