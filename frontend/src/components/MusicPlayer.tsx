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
  Loader2,
  MicVocal,
  ChevronDown,
  MoreHorizontal,
} from "lucide-react";
import { usePlayer } from "@/context/PlayerContext";
import { useData } from "@/context/DataContext";
import { useUI } from "@/context/UIContext";
import { resolveUrl } from "@/lib/api";
import { formatTime } from "@/lib/format";
import { Lyrics } from "@/components/Lyrics";
import { SongActions } from "@/components/SongActions";
import { Song } from "@/types";

const FALLBACK = "https://images.unsplash.com/photo-1614680376573-df3480f0c6ff?w=200&q=80";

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
    loading,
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
  const volumeRef = useRef<HTMLDivElement | null>(null);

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
        <div className="relative w-full max-w-[760px] h-[68px] rounded-[24px] border border-border/40 bg-card/95 dark:bg-[#141414]/95 backdrop-blur-2xl shadow-[0_12px_36px_rgba(0,0,0,0.2)] dark:shadow-[0_16px_40px_rgba(0,0,0,0.6)] px-3.5 md:px-5 pointer-events-auto overflow-hidden">


          <div className="h-full flex items-center justify-between gap-3 md:gap-4">
            {/* Left: Song Info / Blank artwork */}
            <div className="flex items-center gap-3 min-w-0 w-[32%] md:w-[28%]">
              {currentSong ? (
                <>
                  <img
                    src={resolveUrl(currentSong.coverUrl) || FALLBACK}
                    alt=""
                    onError={(e) => {
                      e.currentTarget.src = FALLBACK;
                    }}
                    onClick={() => handleSetExpanded(true)}
                    className="w-10 h-10 md:w-11 md:h-11 rounded-lg object-cover shrink-0 shadow-md cursor-pointer hover:opacity-90 transition-opacity"
                    data-testid="player-artwork"
                  />
                  <div className="min-w-0">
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
                  <div className="hidden md:flex items-center gap-0.5 shrink-0">
                    <button
                      onClick={() => toggleFavorite(currentSong)}
                      data-testid="player-like"
                      className={`p-1.5 rounded-full transition-colors ${
                        liked ? "text-[#ff4d70]" : "text-muted-foreground hover:text-foreground"
                      }`}
                      aria-label="Favorite"
                    >
                      <Star size={15} className={liked ? "fill-[#ff4d70]" : ""} />
                    </button>
                    <SongActions
                      song={currentSong}
                      testid="player-more-desktop"
                      trigger={
                        <button
                          type="button"
                          className="p-1.5 rounded-full text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                          aria-label="More options"
                        >
                          <MoreHorizontal size={16} />
                        </button>
                      }
                    />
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
            <div className="flex flex-col items-center justify-center gap-1.5 flex-1 max-w-[48%]">
              <div className="flex items-center gap-3 md:gap-5 text-foreground">
                <button
                  onClick={toggleShuffle}
                  data-testid="player-shuffle"
                  disabled={!currentSong}
                  className={`transition-colors ${
                    shuffle
                      ? "text-[#ff4d70]"
                      : "text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:hover:text-muted-foreground"
                  }`}
                  aria-label="Shuffle"
                >
                  <Shuffle size={15} />
                </button>
                <button
                  onClick={prev}
                  data-testid="player-prev"
                  disabled={!currentSong}
                  className="text-muted-foreground hover:text-foreground transition-colors disabled:opacity-30 disabled:hover:text-muted-foreground"
                  aria-label="Previous"
                >
                  <SkipBack size={18} className="fill-current" />
                </button>
                <button
                  onClick={togglePlay}
                  data-testid="player-playpause"
                  className="w-10 h-10 flex items-center justify-center rounded-full bg-primary text-white shadow-none hover:-translate-y-[1px] active:scale-[0.97] transition-all cursor-pointer"
                  aria-label={
                    needsPlaybackTap ? "Tap again to start playback" : isPlaying ? "Pause" : "Play"
                  }
                  title={needsPlaybackTap ? "Tap again to start playback" : undefined}
                >
                  {loading && !needsPlaybackTap ? (
                    <Loader2 size={18} className="animate-spin" />
                  ) : isPlaying ? (
                    <Pause size={18} className="fill-current" />
                  ) : (
                    <Play size={18} className="fill-current ml-0.5" />
                  )}
                </button>
                <button
                  onClick={() => next(false)}
                  data-testid="player-next"
                  disabled={!currentSong}
                  className="text-muted-foreground hover:text-foreground transition-colors disabled:opacity-30 disabled:hover:text-muted-foreground"
                  aria-label="Next"
                >
                  <SkipForward size={18} className="fill-current" />
                </button>
                <button
                  onClick={toggleRepeat}
                  data-testid="player-repeat"
                  disabled={!currentSong}
                  className={`hidden md:block transition-colors ${
                    repeat !== "off"
                      ? "text-[#ff4d70]"
                      : "text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:hover:text-muted-foreground"
                  }`}
                  aria-label="Repeat"
                >
                  {repeat === "one" ? <Repeat1 size={15} /> : <Repeat size={15} />}
                </button>
              </div>

              <div className="hidden md:flex items-center gap-1.5 w-full max-w-[260px]">
                <span
                  className="text-[9px] text-muted-foreground tabular-nums w-7 text-right"
                  data-testid="player-current-time"
                >
                  {formatTime(progress)}
                </span>
                <Slider
                  value={[progress]}
                  max={dur}
                  step={0.1}
                  onValueChange={(v) => seek(v[0])}
                  className="cursor-pointer flex-1 [&>span:first-child]:h-1 [&>span:first-child]:rounded-full [&>span:last-child]:h-1 [&>span:last-child]:w-1"
                  data-testid="player-progress"
                />
                <span
                  className="text-[9px] text-muted-foreground tabular-nums w-7 flex items-center gap-1"
                  data-testid="player-duration"
                >
                  {error ? "err" : `-${formatTime(Math.max(0, dur - progress))}`}
                </span>
              </div>
            </div>

            {/* Right: Actions */}
            <div
              ref={volumeRef}
              className="relative flex items-center justify-end w-[32%] md:w-[28%] pr-0.5 md:pr-1"
              data-testid="player-volume-wrapper"
            >
              {/* Mic & Queue: smoothly fade out and slide left when volume bar expands */}
              <div
                className={`flex items-center gap-1.5 md:gap-3 transition-all duration-300 ease-out ${
                  showVolume
                    ? "opacity-0 -translate-x-3 pointer-events-none"
                    : "opacity-100 translate-x-0 pointer-events-auto"
                }`}
              >
                <button
                  onClick={() => handleSetExpanded("lyrics")}
                  disabled={!currentSong}
                  data-testid="player-lyrics"
                  className="p-1.5 md:p-2 rounded-full text-muted-foreground hover:text-foreground transition-colors disabled:opacity-30"
                  aria-label="Lyrics"
                >
                  <MicVocal size={16} />
                </button>
                <button
                  onClick={toggleQueue}
                  data-testid="player-queue"
                  className={`p-1.5 md:p-2 rounded-full transition-colors ${
                    queueOpen ? "text-[#ff4d70]" : "text-muted-foreground hover:text-foreground"
                  }`}
                  aria-label="Queue"
                >
                  <ListMusic size={16} />
                </button>
              </div>

              {/* Apple Music-style Collapsible Volume Bar: expands to the LEFT covering the mic/queue */}
              <div
                className={`absolute right-9 md:right-10 top-1/2 -translate-y-1/2 flex items-center transition-all duration-300 ease-out origin-right ${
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
                  className="cursor-pointer w-full [&>span:first-child]:h-1 [&>span:first-child]:rounded-full [&>span:last-child]:h-2 [&>span:last-child]:w-2 [&>span:last-child]:block [&>span:last-child]:rounded-full [&>span:last-child]:bg-foreground [&>span:last-child]:shadow-sm"
                  data-testid="player-volume"
                />
              </div>

              {/* Speaker Toggle Button (Only ONE audio icon) */}
              <button
                onClick={() => setShowVolume((prev) => !prev)}
                onDoubleClick={toggleMute}
                data-testid="player-mute"
                className={`p-1.5 md:p-2 rounded-full transition-colors shrink-0 cursor-pointer ml-1.5 md:ml-2 ${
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
    volume,
    muted,
    loading,
    needsPlaybackTap,
    togglePlay,
    next,
    prev,
    seek,
    setVolume,
    toggleMute,
    shuffle,
    repeat,
    toggleShuffle,
    toggleRepeat,
  } = usePlayer();
  const { isFavorite, toggleFavorite } = useData();
  const [mobileTab, setMobileTab] = useState(initialTab === "lyrics" ? "lyrics" : "player");

  const activeSong = currentSong || song;
  const liked = activeSong && isFavorite(activeSong.id);
  const dur =
    duration > 0
      ? duration
      : activeSong?.duration && activeSong.duration > 0
        ? activeSong.duration
        : 210;
  const VolIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  if (!activeSong) return null;

  return (
    <div
      className="fixed inset-0 z-[60] bg-[#0c0c0c] text-white animate-fade-in overflow-hidden pointer-events-auto"
      data-testid="now-playing"
    >
      {/* Apple Music style high-performance ambient dynamic color aura */}
      <div
        className="absolute inset-0 overflow-hidden pointer-events-none select-none"
        style={{
          transform: "translateZ(0)",
          willChange: "transform",
          contain: "strict",
          isolation: "isolate",
        }}
      >
        {/* Hardware-accelerated artwork ambient glow with smooth crossfade */}
        <div
          className="absolute inset-0 bg-cover bg-center scale-125 filter blur-[28px] opacity-40 saturate-[1.6] brightness-[0.7] transition-all duration-700 ease-out pointer-events-none"
          style={{
            backgroundImage: `url(${resolveUrl(activeSong.coverUrl)})`,
            transform: "translateZ(0)",
          }}
        />

        {/* Soft flowing atmospheric accent orbs (lightweight GPU rendering) */}
        <div
          className="absolute -top-[10%] -left-[10%] w-[65vw] h-[65vw] max-w-[700px] max-h-[700px] rounded-full opacity-45 filter blur-[20px] animate-aura-1 pointer-events-none"
          style={{
            background:
              "radial-gradient(circle, rgba(236, 72, 153, 0.45) 0%, rgba(168, 85, 247, 0.2) 45%, transparent 70%)",
            transform: "translateZ(0)",
          }}
        />
        <div
          className="absolute -bottom-[10%] -right-[10%] w-[70vw] h-[70vw] max-w-[750px] max-h-[750px] rounded-full opacity-45 filter blur-[20px] animate-aura-2 pointer-events-none"
          style={{
            background:
              "radial-gradient(circle, rgba(99, 102, 241, 0.45) 0%, rgba(59, 130, 246, 0.2) 45%, transparent 70%)",
            transform: "translateZ(0)",
          }}
        />

        {/* Deep dark gradient overlay for crystal-clear lyrics readability and clean header contrast */}
        <div className="absolute inset-0 bg-black/40" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/85 via-transparent to-black/90" />
      </div>

      {/* Top Header Actions */}
      <div className="absolute top-9 sm:top-8 lg:top-8 inset-x-5 sm:inset-x-8 lg:inset-x-12 landscape:max-lg:top-4 landscape:max-lg:inset-x-6 flex items-center justify-between z-20 pointer-events-auto">
        <button
          onClick={onClose}
          data-testid="now-playing-close"
          className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 border border-white/10 text-white flex items-center justify-center transition-all cursor-pointer hover:scale-105 active:scale-95 shadow-md"
          aria-label="Close"
        >
          <ChevronDown size={22} />
        </button>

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

      <div className="relative z-10 h-full grid grid-cols-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.2fr)] lg:gap-12 xl:gap-16 landscape:max-lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] landscape:max-lg:gap-4 px-4 sm:px-6 md:px-12 lg:px-16 pt-16 sm:pt-20 pb-4 sm:pb-8 lg:py-8 landscape:max-lg:pt-6 landscape:max-lg:pb-3 max-w-[1440px] mx-auto overflow-y-auto lg:overflow-hidden select-none">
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
            className="w-[68vw] h-[68vw] max-w-[310px] max-h-[310px] sm:max-w-none sm:max-h-none sm:w-80 sm:h-80 md:w-[400px] md:h-[400px] lg:w-[440px] lg:h-[440px] xl:w-[480px] xl:h-[480px] lg:max-h-none lg:max-w-none landscape:max-lg:w-28 landscape:max-lg:h-28 landscape:max-lg:sm:w-32 landscape:max-lg:sm:h-32 rounded-2xl sm:rounded-3xl object-cover shadow-[0_24px_60px_rgba(0,0,0,0.75)] border border-white/15 shrink-0 animate-fade-in"
          />
          <div className="w-full max-w-[350px] sm:max-w-[400px] lg:max-w-[440px] xl:max-w-[480px] landscape:max-lg:max-w-[340px]">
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
                  <Star size={20} className={liked ? "fill-primary" : ""} />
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
                {formatTime(progress)}
              </span>
              <Slider
                value={[progress]}
                max={dur}
                step={0.1}
                onValueChange={(v) => seek(v[0])}
                className="cursor-pointer flex-1"
              />
              <span className="text-[10px] sm:text-xs text-white/60 tabular-nums w-8 sm:w-10 text-left">
                {formatTime(dur)}
              </span>
            </div>
            <div className="relative z-20 flex items-center justify-center gap-4 sm:gap-7 mt-1.5 sm:mt-4 landscape:mt-1">
              <button
                type="button"
                onClick={toggleShuffle}
                className={
                  shuffle ? "text-primary" : "text-white/60 hover:text-white transition-colors"
                }
                aria-label="Shuffle"
              >
                <Shuffle size={18} className="lg:w-5 lg:h-5" />
              </button>
              <button
                type="button"
                onClick={prev}
                className="text-white hover:scale-105 active:scale-95 transition-all"
                aria-label="Previous"
              >
                <SkipBack
                  size={22}
                  className="fill-current sm:size-[26px] lg:w-[30px] lg:h-[30px]"
                />
              </button>
              <button
                type="button"
                onClick={togglePlay}
                className="w-10 h-10 sm:w-14 sm:h-14 flex items-center justify-center rounded-full bg-white text-black hover:scale-105 active:scale-95 transition-all shadow-none"
                aria-label={
                  needsPlaybackTap ? "Tap again to start playback" : isPlaying ? "Pause" : "Play"
                }
              >
                {loading && !needsPlaybackTap ? (
                  <Loader2
                    size={20}
                    className="animate-spin sm:size-[24px] lg:w-[30px] lg:h-[30px]"
                  />
                ) : isPlaying ? (
                  <Pause
                    size={20}
                    className="fill-current sm:size-[24px] lg:w-[30px] lg:h-[30px]"
                  />
                ) : (
                  <Play
                    size={20}
                    className="fill-current ml-0.5 sm:size-[24px] lg:w-[30px] lg:h-[30px]"
                  />
                )}
              </button>
              <button
                type="button"
                onClick={() => next(false)}
                className="text-white hover:scale-105 active:scale-95 transition-all"
                aria-label="Next"
              >
                <SkipForward
                  size={22}
                  className="fill-current sm:size-[26px] lg:w-[30px] lg:h-[30px]"
                />
              </button>
              <button
                type="button"
                onClick={toggleRepeat}
                className={
                  repeat !== "off"
                    ? "text-primary"
                    : "text-white/60 hover:text-white transition-colors"
                }
                aria-label="Repeat"
              >
                {repeat === "one" ? (
                  <Repeat1 size={18} className="lg:w-5 lg:h-5" />
                ) : (
                  <Repeat size={18} className="lg:w-5 lg:h-5" />
                )}
              </button>
            </div>

            {/* Volume Slider */}
            <div className="w-full flex items-center gap-2 mt-2 sm:mt-4 landscape:mt-1">
              <span className="w-8 sm:w-10 flex justify-end">
                <button
                  type="button"
                  onClick={toggleMute}
                  className="text-white/60 hover:text-white transition-colors p-1 cursor-pointer"
                  aria-label="Mute"
                >
                  <VolIcon size={16} />
                </button>
              </span>
              <Slider
                value={[muted ? 0 : volume]}
                max={1}
                step={0.01}
                onValueChange={(v) => setVolume(v[0])}
                className="cursor-pointer flex-1 [&>span:first-child]:h-1.5 [&>span:first-child]:rounded-full [&>span:last-child]:h-3 [&>span:last-child]:w-3"
              />
              <span className="w-8 sm:w-10" />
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
