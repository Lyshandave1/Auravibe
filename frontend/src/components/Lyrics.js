import { useEffect, useState, useRef } from "react";
import { api } from "@/lib/api";
import { usePlayer } from "@/context/PlayerContext";
import { Loader2, Music4, AlertCircle, Zap } from "lucide-react";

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
        <Music4 size={40} className="text-muted-foreground" />
        <p className="text-muted-foreground font-semibold">Lyrics not available for this track</p>
        <p className="text-xs text-muted-foreground/60 max-w-xs">We couldn't find lyrics from our providers. Try a different song or check back later.</p>
      </div>
    );
  }

  if (synced.length === 0) {
    return (
      <div ref={containerRef} className="h-full overflow-y-auto scrollbar-hide px-4 py-12" data-testid="lyrics-plain">
        {data.plain.split("\n").map((line, i) => (
          <p key={i} className="text-3xl md:text-4xl font-display font-semibold text-foreground/60 leading-relaxed py-3">{line || "\u00A0"}</p>
        ))}
      </div>
    );
  }

  return (
    <div ref={containerRef} className="h-full overflow-y-auto scrollbar-hide px-6 py-16" data-testid="lyrics-synced">
      {synced.map((line, i) => {
        const isActive = i === activeIndex;
        const isPast = i < activeIndex;

        let opacity = "text-foreground/35";
        let size = "text-[1.6rem] md:text-[2.1rem]";
        let weight = "font-semibold";
        let letterSpacing = "tracking-[-0.03em]";

        if (isPast) {
          opacity = "text-foreground/20";
        } else if (isActive) {
          opacity = "text-white";
          size = "text-[2.4rem] md:text-[3.2rem]";
          weight = "font-black";
          letterSpacing = "tracking-[-0.05em]";
        }

        return (
          <p
            key={i}
            ref={isActive ? activeRef : null}
            onClick={() => seek(line.t + 0.05)}
            className={`${size} ${weight} ${opacity} ${letterSpacing} leading-[1.08] py-3 cursor-pointer transition-all duration-500 ease-out ${
              isActive ? "scale-100 drop-shadow-[0_10px_30px_rgba(255,255,255,0.18)]" : "scale-[0.98]"
            }`}
          >
            {line.text}
          </p>
        );
      })}
    </div>
  );
}
