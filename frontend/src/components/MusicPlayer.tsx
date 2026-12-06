import React, { useState, useEffect, useRef } from "react";
import { Slider } from "@/components/ui/slider";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Volume2,
  Volume1,
  VolumeX,
  ListMusic,
  Star,
  MicVocal,
  ChevronDown,
  MoreHorizontal,
  Music2,
} from "lucide-react";
import { usePlayer } from "@/context/PlayerContext";
import { useData } from "@/context/DataContext";
import { useUI } from "@/context/UIContext";
import { resolveUrl } from "@/lib/api";
import { formatTime } from "@/lib/format";
import { extractPaletteFromImage } from "@/lib/colorExtractor";
import { Lyrics } from "@/components/Lyrics";
import { SongActions } from "@/components/SongActions";
import { Song } from "@/types";

export function MusicPlayer() {
  const {
    currentSong,
    isPlaying,
    progress,
    duration,
    volume,
    muted,
    shuffle,
    repeat,
    error,
    needsPlaybackTap,
    togglePlay,
    next,
    prev,
    seek,
    setVolume,
    toggleMute,
    toggleShuffle,
    toggleRepeat,
  } = usePlayer();
  const { isFavorite, toggleFavorite } = useData();
  const { toggleQueue, queueOpen } = useUI();
  const [expanded, setExpanded] = useState<boolean | string>(false);
  const [showVolume, setShowVolume] = useState(false);
  const [scrubProgress, setScrubProgress] = useState<number | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const lastLiveSeekRef = useRef<number>(0);
  const scrubCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const volumeRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setScrubProgress(null);
    setIsScrubbing(false);
    if (scrubCommitTimerRef.current) {
      clearTimeout(scrubCommitTimerRef.current);
      scrubCommitTimerRef.current = null;
    }
  }, [currentSong?.id]);

  const handleScrubChange = (v: number[]) => {
    setIsScrubbing(true);
    setScrubProgress(v[0]);
  };

  const handleScrubCommit = (v: number[]) => {
    const val = v[0];
    setIsScrubbing(false);
    setScrubProgress(val);
    seek(val);
    if (
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement &&
      document.activeElement.getAttribute("role") === "slider"
    ) {
      document.activeElement.blur();
    }
    if (scrubCommitTimerRef.current) clearTimeout(scrubCommitTimerRef.current);
    scrubCommitTimerRef.current = setTimeout(() => {
      setScrubProgress(null);
    }, 600);
  };

  const displayProgress = scrubProgress !== null ? scrubProgress : progress;

  const handleSetExpanded = (val: boolean | string) => {
    setExpanded(val);
  };

  useEffect(() => {
    if (!showVolume) return;
    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (volumeRef.current && !volumeRef.current.contains(e.target as Node)) {
        setShowVolume(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowVolume(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [showVolume]);

  useEffect(() => {
    try {
      sessionStorage.removeItem("av_expanded");
    } catch {}
  }, []);

  useEffect(() => {
    document.body.classList.toggle("av-now-playing", Boolean(expanded));
    return () => document.body.classList.remove("av-now-playing");
  }, [expanded]);

  useEffect(() => {
    const handleGlobalShortcuts = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable ||
          target.closest("[contenteditable='true']"))
      ) {
        return;
      }

      if (e.code === "Space" && !e.shiftKey) {
        // Ignore if a button/link is actively focused so standard Enter/Space activation works
        if (target && (target.tagName === "BUTTON" || target.tagName === "A" || target.getAttribute("role") === "button" || target.getAttribute("role") === "slider")) {
          return;
        }
        if (currentSong) {
          e.preventDefault();
          togglePlay();
        }
      } else if (e.shiftKey && (e.key === "N" || e.key === "n")) {
        if (currentSong) {
          e.preventDefault();
          next();
        }
      } else if (e.shiftKey && (e.key === "P" || e.key === "p")) {
        if (currentSong) {
          e.preventDefault();
          prev();
        }
      } else if (!e.shiftKey && (e.key === "m" || e.key === "M")) {
        e.preventDefault();
        toggleMute();
      } else if (!e.shiftKey && (e.key === "l" || e.key === "L")) {
        if (currentSong) {
          e.preventDefault();
          setExpanded((prev) => (prev === "lyrics" ? false : "lyrics"));
        }
      } else if (!e.shiftKey && (e.key === "q" || e.key === "Q")) {
        e.preventDefault();
        toggleQueue();
      }
    };

    window.addEventListener("keydown", handleGlobalShortcuts);
    return () => window.removeEventListener("keydown", handleGlobalShortcuts);
  }, [currentSong, togglePlay, next, prev, toggleMute, toggleQueue]);

  const liked = currentSong && isFavorite(currentSong.id);
  const dur =
    duration > 0
      ? duration
      : currentSong?.duration && currentSong.duration > 0
        ? currentSong.duration
        : 210;
  const VolIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  const activeSong: Song | null =
    currentSong ||
    (() => {
      try {
        const q = JSON.parse(localStorage.getItem("av_queue") || "[]");
        const idx = JSON.parse(localStorage.getItem("av_index") || "-1");
        return idx >= 0 && idx < q.length ? q[idx] : null;
      } catch {
        return null;
      }
    })();

  return (
    <>
      <div
        className="fixed left-0 right-0 z-50 px-3 md:px-6 pointer-events-none flex justify-center"
        style={{ bottom: "var(--av-player-bottom)" } as React.CSSProperties}
        data-testid="music-player"
      >
        <div className="relative w-full max-w-[760px] h-[62px] md:h-[76px] rounded-[22px] md:rounded-[26px] border border-border/40 bg-card/95 dark:bg-[#141414]/95 backdrop-blur-2xl shadow-[0_12px_36px_rgba(0,0,0,0.2)] dark:shadow-[0_16px_40px_rgba(0,0,0,0.6)] px-3.5 md:px-5 pointer-events-auto overflow-hidden">
          <div className="h-full flex items-center justify-between gap-2.5 sm:gap-3 md:gap-4">
            {/* Left: Song Info / Blank artwork */}
            <div
              onClick={() => currentSong && handleSetExpanded(true)}
              className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 md:w-[30%] md:flex-initial cursor-pointer select-none"
            >
              {currentSong ? (
                <>
                  <div className="w-10 h-10 md:w-11 md:h-11 rounded-lg overflow-hidden shrink-0 shadow-md bg-elevated flex items-center justify-center">
                    {resolveUrl(currentSong.coverUrl) ? (
                      <img
                        src={resolveUrl(currentSong.coverUrl)}
                        alt=""
                        onError={(e) => {
                          (e.currentTarget as HTMLElement).style.display = "none";
                        }}
                        className="w-full h-full object-cover hover:opacity-90 transition-opacity"
                        data-testid="player-artwork"
                      />
                    ) : (
                      <Music2 size={18} className="text-muted-foreground/60" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p
                      className="text-sm font-semibold truncate text-foreground"
                      data-testid="player-title"
                    >
                      {currentSong.title}
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {currentSong.artist}
                    </p>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => toggleFavorite(currentSong)}
                      data-testid="player-like"
                      className={`p-1.5 rounded-full active:scale-90 transition-transform duration-150 select-none touch-manipulation cursor-pointer ${
                        liked ? "text-[#ff4d70]" : "text-muted-foreground hover:text-foreground"
                      }`}
                      aria-label="Favorite"
                    >
                      <Star size={18} className={liked ? "fill-[#ff4d70]" : ""} />
                    </button>
                    <div className="hidden md:block">
                      <SongActions
                        song={currentSong}
                        testid="player-more-desktop"
                        trigger={
                          <button
                            type="button"
                            className="p-1.5 rounded-full active:scale-90 transition-transform duration-150 select-none touch-manipulation text-muted-foreground hover:text-foreground cursor-pointer"
                            aria-label="More options"
                          >
                            <MoreHorizontal size={16} />
                          </button>
                        }
                      />
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="w-10 h-10 md:w-11 md:h-11 rounded-lg bg-muted border border-border/40 flex items-center justify-center shrink-0">
                    <Play size={16} className="text-muted-foreground ml-0.5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-muted-foreground">Select a song</p>
                  </div>
                </>
              )}
            </div>

            {/* Center: Controls + Timeline Slider */}
            <div className="flex flex-col items-center justify-center gap-1.5 shrink-0 md:flex-1 md:max-w-[48%]">
              <div className="flex items-center gap-2 sm:gap-3 md:gap-5 text-foreground">
                <button
                  onClick={toggleShuffle}
                  data-testid="player-shuffle"
                  disabled={!currentSong}
                  className={`hidden sm:block active:scale-90 transition-transform duration-150 p-1 select-none touch-manipulation cursor-pointer ${
                    shuffle
                      ? "text-[#ff4d70]"
                      : "text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:hover:text-muted-foreground"
                  }`}
                  aria-label="Shuffle"
                >
                  <Shuffle size={15} />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    prev();
                  }}
                  data-testid="player-prev"
                  disabled={!currentSong}
                  className="text-muted-foreground hover:text-foreground active:scale-90 transition-transform duration-150 disabled:opacity-30 disabled:hover:text-muted-foreground p-1 select-none touch-manipulation cursor-pointer"
                  aria-label="Previous"
                >
                  <SkipBack size={19} className="fill-current" />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    togglePlay();
                  }}
                  data-testid="player-playpause"
                  className="w-9 h-9 md:w-10 md:h-10 flex items-center justify-center rounded-full bg-foreground text-background shadow-md active:scale-95 transition-transform duration-150 ease-out cursor-pointer select-none touch-manipulation shrink-0"
                  aria-label={
                    needsPlaybackTap ? "Tap again to start playback" : isPlaying ? "Pause" : "Play"
                  }
                  title={needsPlaybackTap ? "Tap again to start playback" : undefined}
                >
                  {isPlaying ? (
                    <Pause size={18} className="fill-current" />
                  ) : (
                    <Play size={18} className="fill-current ml-0.5" />
                  )}
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    next(false);
                  }}
                  data-testid="player-next"
                  disabled={!currentSong}
                  className="text-muted-foreground hover:text-foreground active:scale-90 transition-transform duration-150 disabled:opacity-30 disabled:hover:text-muted-foreground p-1 select-none touch-manipulation cursor-pointer"
                  aria-label="Next"
                >
                  <SkipForward size={19} className="fill-current" />
                </button>
                <button
                  onClick={toggleRepeat}
                  data-testid="player-repeat"
                  disabled={!currentSong}
                  className={`hidden md:block active:scale-90 transition-transform duration-150 p-1 select-none touch-manipulation cursor-pointer ${
                    repeat !== "off"
                      ? "text-[#ff4d70]"
                      : "text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:hover:text-muted-foreground"
                  }`}
                  aria-label="Repeat"
                >
                  {repeat === "one" ? <Repeat1 size={15} /> : <Repeat size={15} />}
                </button>
              </div>

              <div className="hidden md:flex items-center gap-2 w-full max-w-[268px]">
                <span
                  className="text-[10px] text-muted-foreground tabular-nums w-8 text-right font-medium"
                  data-testid="player-current-time"
                >
                  {formatTime(displayProgress)}
                </span>
                <Slider
                  value={[displayProgress]}
                  max={dur}
                  step={0.1}
                  onValueChange={handleScrubChange}
                  onValueCommit={handleScrubCommit}
                  data-scrubbing={isScrubbing ? "true" : undefined}
                  className="group/slider cursor-pointer flex-1 [&>span:first-child]:h-1.5 [&>span:first-child]:rounded-full [&>span:last-child]:h-2 [&>span:last-child]:w-2 [&>span:last-child]:opacity-0 [@media(hover:hover)]:hover:[&>span:last-child]:opacity-100 active:[&>span:last-child]:opacity-100 data-[scrubbing=true]:[&>span:last-child]:opacity-100 [&>span:last-child]:transition-opacity"
                  data-testid="player-progress"
                />
                <span
                  className="text-[10px] text-muted-foreground tabular-nums w-8 text-left font-medium"
                  data-testid="player-duration"
                >
                  {error ? "err" : `-${formatTime(Math.max(0, dur - displayProgress))}`}
                </span>
              </div>
            </div>

            {/* Right: Actions (Desktop Lyrics/Queue/Volume) */}
            <div
              ref={volumeRef}
              className="hidden md:flex relative items-center justify-end md:w-[26%] pr-0.5 md:pr-1 shrink-0"
              data-testid="player-volume-wrapper"
            >
              {/* Mic & Queue: smoothly fade out and slide left when volume bar expands */}
              <div
                className={`flex items-center gap-1 sm:gap-1.5 md:gap-2.5 transition-all duration-300 ease-out ${
                  showVolume
                    ? "md:opacity-0 md:-translate-x-3 md:pointer-events-none"
                    : "opacity-100 translate-x-0 pointer-events-auto"
                }`}
              >
                <button
                  onClick={() => handleSetExpanded(expanded ? false : "lyrics")}
                  disabled={!currentSong}
                  data-testid="player-lyrics"
                  className={`p-1.5 md:p-2 rounded-full active:scale-90 transition-transform duration-150 select-none touch-manipulation disabled:opacity-30 cursor-pointer ${
                    expanded ? "text-[#ff4d70]" : "text-muted-foreground hover:text-foreground"
                  }`}
                  aria-label="Lyrics"
                >
                  <MicVocal size={16} />
                </button>
                <button
                  onClick={toggleQueue}
                  data-testid="player-queue"
                  className={`p-1.5 md:p-2 rounded-full active:scale-90 transition-transform duration-150 select-none touch-manipulation cursor-pointer ${
                    queueOpen ? "text-[#ff4d70]" : "text-muted-foreground hover:text-foreground"
                  }`}
                  aria-label="Queue"
                >
                  <ListMusic size={16} />
                </button>
              </div>

              {/* Apple Music-style Collapsible Volume Bar (Desktop): expands to the LEFT covering the mic/queue */}
              <div
                className={`hidden md:flex absolute right-9 md:right-10 top-1/2 -translate-y-1/2 items-center transition-all duration-300 ease-out origin-right ${
                  showVolume
                    ? "w-[66px] sm:w-[72px] opacity-100 scale-100 pointer-events-auto pr-1"
                    : "w-0 opacity-0 scale-95 pointer-events-none overflow-hidden"
                }`}
              >
                <Slider
                  value={[muted ? 0 : volume]}
                  max={1}
                  step={0.01}
                  onValueChange={(v) => {
                    if (muted) toggleMute();
                    setVolume(v[0]);
                  }}
                  className="cursor-pointer w-full [&>span:first-child]:h-1 [&>span:first-child]:rounded-full [&>span:last-child]:h-2.5 [&>span:last-child]:w-2.5 [&>span:last-child]:block [&>span:last-child]:rounded-full [&>span:last-child]:bg-foreground [&>span:last-child]:shadow-sm"
                  data-testid="player-volume"
                />
              </div>

              {/* Speaker Toggle Button (Desktop) */}
              <button
                onClick={() => setShowVolume((prev) => !prev)}
                onDoubleClick={toggleMute}
                data-testid="player-mute"
                className={`hidden md:inline-flex p-1.5 md:p-2 rounded-full active:scale-90 transition-transform duration-150 select-none touch-manipulation shrink-0 cursor-pointer ml-1.5 md:ml-2 ${
                  showVolume
                    ? "text-[#ff4d70]"
                    : "text-muted-foreground hover:text-foreground"
                }`}
                aria-label="Volume"
              >
                <VolIcon size={16} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {expanded && activeSong && (
        <NowPlaying
          song={activeSong}
          initialTab={typeof expanded === "string" ? expanded : "player"}
          onClose={() => handleSetExpanded(false)}
        />
      )}
    </>
  );
}

interface NowPlayingProps {
  song: Song;
  initialTab?: string;
  onClose: () => void;
}

function NowPlaying({ song, initialTab = "player", onClose }: NowPlayingProps) {
  const {
    currentSong,
    isPlaying,
    progress,
    duration,
    needsPlaybackTap,
    togglePlay,
    next,
    prev,
    seek,
    shuffle,
    repeat,
    toggleShuffle,
    toggleRepeat,
  } = usePlayer();
  const { isFavorite, toggleFavorite } = useData();
  const [mobileTab, setMobileTab] = useState(initialTab === "lyrics" ? "lyrics" : "player");
  useEffect(() => {
    setMobileTab(initialTab === "lyrics" ? "lyrics" : "player");
  }, [initialTab]);
  const [showRemainingTime, setShowRemainingTime] = useState(true);
  const [palette, setPalette] = useState<[string, string, string] | null>(null);
  const [scrubProgress, setScrubProgress] = useState<number | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const lastLiveSeekRef = useRef<number>(0);
  const scrubCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeSong = currentSong || song;
  const liked = activeSong && isFavorite(activeSong.id);

  useEffect(() => {
    setScrubProgress(null);
    setIsScrubbing(false);
    if (scrubCommitTimerRef.current) {
      clearTimeout(scrubCommitTimerRef.current);
      scrubCommitTimerRef.current = null;
    }
  }, [activeSong?.id]);

  const handleScrubChange = (v: number[]) => {
    setIsScrubbing(true);
    setScrubProgress(v[0]);
  };

  const handleScrubCommit = (v: number[]) => {
    const val = v[0];
    setIsScrubbing(false);
    setScrubProgress(val);
    seek(val);
    if (
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement &&
      document.activeElement.getAttribute("role") === "slider"
    ) {
      document.activeElement.blur();
    }
    if (scrubCommitTimerRef.current) clearTimeout(scrubCommitTimerRef.current);
    scrubCommitTimerRef.current = setTimeout(() => {
      setScrubProgress(null);
    }, 600);
  };

  const displayProgress = scrubProgress !== null ? scrubProgress : progress;

  // Dynamically extract dominant colors from the album cover for the Apple Music liquid aurora mesh
  useEffect(() => {
    if (!activeSong?.coverUrl) return;
    let alive = true;
    extractPaletteFromImage(resolveUrl(activeSong.coverUrl)).then((colors) => {
      if (alive) setPalette(colors);
    });
    return () => {
      alive = false;
    };
  }, [activeSong?.coverUrl]);

  const dur =
    duration > 0
      ? duration
      : activeSong?.duration && activeSong.duration > 0
        ? activeSong.duration
        : 210;

  if (!activeSong) return null;

  return (
    <div
      className="fixed inset-0 h-[100dvh] z-[60] bg-[#0c0c0c] text-white animate-fade-in overflow-hidden pointer-events-auto"
      data-testid="now-playing"
    >
      {/* Apple Music Living Liquid Mesh Background (GPU-Composited Layers) */}
      <div
        className="absolute inset-0 overflow-hidden pointer-events-none select-none bg-[#0b0a0a]"
        style={{
          contain: "strict",
          isolation: "isolate",
        }}
      >
        {/* Base Blurred Cover Backdrop */}
        <div
          key={`art-base-${activeSong.id}`}
          className="absolute inset-0 bg-cover bg-center blur-[38px] sm:blur-[60px] scale-125 opacity-60 saturate-[1.85] brightness-[0.78] transition-opacity duration-700 ease-out pointer-events-none"
          style={{
            backgroundImage: `url(${resolveUrl(activeSong.coverUrl)})`,
          }}
        />

        {/* Counter-Rotating Orbiting Blurred Artwork Mesh Layers */}
        <div
          key={`art-orbit-1-${activeSong.id}`}
          className="absolute -inset-[25%] bg-cover bg-center blur-[44px] sm:blur-[72px] opacity-65 saturate-[2.1] animate-am-art-orbit-1 pointer-events-none"
          style={{
            backgroundImage: `url(${resolveUrl(activeSong.coverUrl)})`,
          }}
        />
        <div
          key={`art-orbit-2-${activeSong.id}`}
          className="hidden sm:block absolute -inset-[20%] bg-cover bg-center blur-[78px] opacity-60 saturate-[2.0] animate-am-art-orbit-2 pointer-events-none"
          style={{
            backgroundImage: `url(${resolveUrl(activeSong.coverUrl)})`,
          }}
        />

        {/* Three Vibrant Extracted Color Orbs */}
        <div
          className="absolute -top-[22%] -left-[18%] w-[85vw] h-[85vw] max-w-[880px] max-h-[880px] rounded-full opacity-70 animate-warm-liquid-1 pointer-events-none"
          style={{
            background: `radial-gradient(circle, ${
              palette?.[0] || "rgba(225, 29, 72, 0.55)"
            } 0%, transparent 68%)`,
          }}
        />
        <div
          className="absolute -bottom-[24%] -right-[16%] w-[88vw] h-[88vw] max-w-[920px] max-h-[920px] rounded-full opacity-65 animate-warm-liquid-2 pointer-events-none"
          style={{
            background: `radial-gradient(circle, ${
              palette?.[1] || "rgba(147, 51, 234, 0.48)"
            } 0%, transparent 70%)`,
          }}
        />
        <div
          className="absolute top-[18%] left-[25%] w-[75vw] h-[75vw] max-w-[780px] max-h-[780px] rounded-full opacity-55 animate-warm-liquid-3 pointer-events-none"
          style={{
            background: `radial-gradient(circle, ${
              palette?.[2] || "rgba(56, 189, 248, 0.42)"
            } 0%, transparent 68%)`,
          }}
        />

        {/* Balanced Readability Scrim preserving vibrant moving colors */}
        <div className="absolute inset-0 bg-black/22 pointer-events-none" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/35 via-black/15 to-black/55 pointer-events-none" />
      </div>

      {/* Top Header Actions */}
      <div
        className="absolute inset-x-5 sm:inset-x-8 lg:inset-x-12 landscape:max-lg:top-4 landscape:max-lg:inset-x-6 flex items-center justify-between z-20 pointer-events-auto"
        style={{ top: "max(1.5rem, calc(var(--av-safe-top) + 0.75rem))" }}
      >
        <button
          onClick={onClose}
          data-testid="now-playing-close"
          className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 border border-white/10 text-white flex items-center justify-center transition-all cursor-pointer hover:scale-105 active:scale-95 shadow-md"
          aria-label="Close"
        >
          <ChevronDown size={22} />
        </button>

        <div className="flex items-center gap-2">
          {/* Mobile Lyrics Toggle */}
          <button
            onClick={() => setMobileTab((t) => (t === "lyrics" ? "player" : "lyrics"))}
            className={`lg:hidden landscape:hidden flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-white/10 transition-all cursor-pointer text-xs font-semibold shadow-md active:scale-95 ${
              mobileTab === "lyrics"
                ? "bg-primary text-white border-primary shadow-lg shadow-primary/30"
                : "bg-white/10 hover:bg-white/20 text-white/80"
            }`}
            aria-label="Toggle Lyrics"
          >
            <MicVocal size={14} />
            <span>{mobileTab === "lyrics" ? "Music" : "Lyrics"}</span>
          </button>
        </div>
      </div>

      <div
        className="relative z-10 h-full grid grid-cols-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.2fr)] lg:gap-12 xl:gap-16 landscape:max-lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] landscape:max-lg:gap-4 px-4 sm:px-6 md:px-12 lg:px-16 pt-16 sm:pt-20 lg:py-8 landscape:max-lg:pt-6 landscape:max-lg:pb-3 max-w-[1440px] mx-auto overflow-hidden select-none"
        style={{ paddingBottom: "max(1rem, calc(var(--av-safe-bottom) + 0.75rem))" }}
      >
        {/* Left: art + controls */}
        <div
          className={`flex-col items-center lg:items-center xl:items-center justify-center gap-2 sm:gap-5 lg:gap-6 landscape:max-lg:gap-1.5 h-full ${
            mobileTab === "lyrics" ? "hidden lg:flex landscape:flex" : "flex"
          }`}
        >
          <img
            key={activeSong.id}
            src={resolveUrl(activeSong.coverUrl)}
            alt={activeSong.title}
            className="w-[86vw] h-[86vw] max-w-[360px] max-h-[360px] sm:max-w-none sm:max-h-none sm:w-80 sm:h-80 md:w-[400px] md:h-[400px] lg:w-[440px] lg:h-[440px] xl:w-[480px] xl:h-[480px] lg:max-h-none lg:max-w-none landscape:max-lg:w-28 landscape:max-lg:h-28 landscape:max-lg:sm:w-32 landscape:max-lg:sm:h-32 rounded-2xl sm:rounded-3xl object-cover shadow-[0_24px_60px_rgba(0,0,0,0.75)] border border-white/15 shrink-0 animate-fade-in"
          />
          <div className="w-full max-w-[360px] sm:max-w-[400px] lg:max-w-[440px] xl:max-w-[480px] landscape:max-lg:max-w-[340px]">
            <div className="flex items-start justify-between gap-2 lg:gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-base sm:text-2xl md:text-3xl font-bold text-white truncate">
                  {activeSong.title}
                </h2>
                <p className="text-white/70 text-xs sm:text-sm mt-0.5 truncate">
                  {activeSong.artist}
                  {activeSong.album ? ` — ${activeSong.album}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => toggleFavorite(activeSong)}
                  className={`p-1.5 sm:p-2 rounded-full transition-colors ${
                    liked ? "text-primary" : "text-white/60 hover:text-white"
                  }`}
                  aria-label="Like"
                >
                  <Star size={22} className={liked ? "fill-primary" : ""} />
                </button>
                <SongActions
                  song={activeSong}
                  testid="now-playing-more"
                  onNavigate={onClose}
                  trigger={
                    <button
                      type="button"
                      className="p-1.5 sm:p-2 rounded-full text-white/60 hover:text-white transition-colors cursor-pointer"
                      aria-label="More options"
                    >
                      <MoreHorizontal size={20} />
                    </button>
                  }
                />
              </div>
            </div>
            <div className="w-full flex items-center gap-2 mt-1.5 sm:mt-4 landscape:mt-1">
              <span className="text-[10px] sm:text-xs text-white/60 tabular-nums w-8 sm:w-10 text-right">
                {formatTime(displayProgress)}
              </span>
              <Slider
                value={[displayProgress]}
                max={dur}
                step={0.1}
                onValueChange={handleScrubChange}
                onValueCommit={handleScrubCommit}
                data-scrubbing={isScrubbing ? "true" : undefined}
                className="cursor-pointer flex-1"
                data-testid="now-playing-progress"
              />
              <button
                type="button"
                onClick={() => setShowRemainingTime((r) => !r)}
                className="text-[10px] sm:text-xs text-white/60 hover:text-white/90 tabular-nums w-9 sm:w-11 text-left cursor-pointer transition-colors"
                title="Click to toggle remaining / total time"
              >
                {showRemainingTime
                  ? `-${formatTime(Math.max(0, dur - displayProgress))}`
                  : formatTime(dur)}
              </button>
            </div>
            <div className="relative z-20 w-full flex items-center justify-between px-1.5 sm:px-3 mt-2 sm:mt-4 landscape:mt-1">
              <button
                type="button"
                onClick={toggleShuffle}
                className={`active:scale-90 transition-transform duration-150 select-none touch-manipulation cursor-pointer ${
                  shuffle ? "text-primary" : "text-white/60 hover:text-white"
                }`}
                aria-label="Shuffle"
              >
                <Shuffle size={22} className="sm:size-[24px] lg:w-5 lg:h-5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  prev();
                }}
                className="text-white hover:text-white/80 active:scale-95 transition-all duration-150 ease-out select-none touch-manipulation cursor-pointer"
                aria-label="Previous"
              >
                <SkipBack
                  size={26}
                  className="fill-current sm:size-[28px] lg:w-[28px] lg:h-[28px]"
                />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  togglePlay();
                }}
                className="w-12 h-12 flex items-center justify-center rounded-full bg-white text-black active:scale-95 transition-transform duration-150 ease-out shadow-md select-none touch-manipulation cursor-pointer shrink-0"
                aria-label={
                  needsPlaybackTap ? "Tap again to start playback" : isPlaying ? "Pause" : "Play"
                }
              >
                {isPlaying ? (
                  <Pause
                    size={22}
                    className="fill-black text-black"
                  />
                ) : (
                  <Play
                    size={22}
                    className="fill-black text-black ml-0.5"
                  />
                )}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  next(false);
                }}
                className="text-white hover:text-white/80 active:scale-95 transition-all duration-150 ease-out select-none touch-manipulation cursor-pointer"
                aria-label="Next"
              >
                <SkipForward
                  size={26}
                  className="fill-current sm:size-[28px] lg:w-[28px] lg:h-[28px]"
                />
              </button>
              <button
                type="button"
                onClick={toggleRepeat}
                className={`active:scale-90 transition-transform duration-150 select-none touch-manipulation cursor-pointer ${
                  repeat !== "off"
                    ? "text-primary"
                    : "text-white/60 hover:text-white"
                }`}
                aria-label="Repeat"
              >
                {repeat === "one" ? (
                  <Repeat1 size={22} className="sm:size-[24px] lg:w-5 lg:h-5" />
                ) : (
                  <Repeat size={22} className="sm:size-[24px] lg:w-5 lg:h-5" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Right: lyrics */}
        <div
          className={`h-full overflow-hidden ${
            mobileTab === "lyrics"
              ? "flex flex-col justify-center"
              : "hidden lg:block landscape:max-lg:flex landscape:max-lg:flex-col landscape:max-lg:justify-center"
          }`}
        >
          <Lyrics song={activeSong} />
        </div>
      </div>
    </div>
  );
}

export default MusicPlayer;
