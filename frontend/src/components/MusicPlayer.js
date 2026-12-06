import { useState, useEffect } from "react";
import { Slider } from "@/components/ui/slider";
import {
  Play, Pause, SkipBack, SkipForward, Shuffle, Repeat, Repeat1,
  Volume2, Volume1, VolumeX, ListMusic, Heart, Loader2, MicVocal, ChevronDown,
  MoreHorizontal, MoreVertical,
} from "lucide-react";
import { usePlayer } from "@/context/PlayerContext";
import { useData } from "@/context/DataContext";
import { useUI } from "@/context/UIContext";
import { resolveUrl } from "@/lib/api";
import { formatTime } from "@/lib/format";
import { Lyrics } from "@/components/Lyrics";
import { SongActions } from "@/components/SongActions";

const FALLBACK = "https://images.unsplash.com/photo-1614680376573-df3480f0c6ff?w=200&q=80";

export function MusicPlayer() {
  const {
    currentSong, isPlaying, progress, duration, volume, muted, shuffle, repeat, loading, error, needsPlaybackTap,
    togglePlay, next, prev, seek, setVolume, toggleMute, toggleShuffle, toggleRepeat,
  } = usePlayer();
  const { isFavorite, toggleFavorite } = useData();
  const { toggleQueue, queueOpen } = useUI();
  const [expanded, setExpanded] = useState(false);

  const handleSetExpanded = (val) => {
    setExpanded(val);
  };

  useEffect(() => {
    document.body.classList.toggle("av-now-playing", expanded);
    return () => document.body.classList.remove("av-now-playing");
  }, [expanded]);

  const liked = currentSong && isFavorite(currentSong.id);
  const dur = duration > 0 ? duration : (currentSong?.duration > 0 ? currentSong.duration : 210);
  const VolIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  const activeSong = currentSong || (() => {
    try {
      const q = JSON.parse(localStorage.getItem("av_queue") || "[]");
      const idx = JSON.parse(localStorage.getItem("av_index") || "-1");
      return idx >= 0 && idx < q.length ? q[idx] : null;
    } catch { return null; }
  })();

  return (
    <>
      <div
        className="fixed left-0 right-0 z-50 px-3 md:px-6 pointer-events-none flex justify-center"
        style={{ bottom: "var(--av-player-bottom)" }}
        data-testid="music-player"
      >
        <div className="relative w-full max-w-[840px] h-[68px] rounded-[24px] border border-border/40 bg-card/95 dark:bg-[#141414]/95 backdrop-blur-2xl shadow-[0_12px_36px_rgba(0,0,0,0.2)] dark:shadow-[0_16px_40px_rgba(0,0,0,0.6)] px-3.5 md:px-5 pointer-events-auto overflow-hidden">
          <div className="md:hidden absolute inset-x-0 top-0">
            <Slider value={[progress]} max={dur} step={0.1} onValueChange={(v) => seek(v[0])} className="cursor-pointer" />
          </div>

          <div className="h-full flex items-center justify-between gap-3 md:gap-4">
            {/* Left: Song Info / Blank artwork */}
            <div className="flex items-center gap-3 min-w-0 w-[32%] md:w-[28%]">
              {currentSong ? (
                <>
                  <img
                    src={resolveUrl(currentSong.coverUrl) || FALLBACK}
                    alt=""
                    onError={(e) => { e.currentTarget.src = FALLBACK; }}
                    onClick={() => handleSetExpanded(true)}
                    className="w-10 h-10 md:w-11 md:h-11 rounded-lg object-cover shrink-0 shadow-md cursor-pointer hover:opacity-90 transition-opacity"
                    data-testid="player-artwork"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate text-foreground" data-testid="player-title">{currentSong.title}</p>
                    <p className="text-[11px] text-muted-foreground truncate">{currentSong.artist}</p>
                  </div>
                  <div className="hidden md:flex items-center gap-0.5 shrink-0">
                    <button
                      onClick={() => toggleFavorite(currentSong)}
                      data-testid="player-like"
                      className={`p-1.5 rounded-full transition-colors ${liked ? "text-[#ff4d70]" : "text-muted-foreground hover:text-foreground"}`}
                      aria-label="Favorite"
                    >
                      <Heart size={15} className={liked ? "fill-[#ff4d70]" : ""} />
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
                <button onClick={toggleShuffle} data-testid="player-shuffle" disabled={!currentSong}
                  className={`transition-colors ${shuffle ? "text-[#ff4d70]" : "text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:hover:text-muted-foreground"}`} aria-label="Shuffle">
                  <Shuffle size={15} />
                </button>
                <button onClick={prev} data-testid="player-prev" disabled={!currentSong} className="text-muted-foreground hover:text-foreground transition-colors disabled:opacity-30 disabled:hover:text-muted-foreground" aria-label="Previous">
                  <SkipBack size={18} className="fill-current" />
                </button>
                <button
                  onClick={togglePlay}
                  data-testid="player-playpause"
                  className={`w-10 h-10 flex items-center justify-center rounded-full bg-primary text-white shadow-[0_4px_16px_rgba(255,51,102,0.4)] hover:scale-105 active:scale-95 transition-transform ${needsPlaybackTap ? "ring-2 ring-amber-300 ring-offset-2 ring-offset-card animate-pulse" : ""}`}
                  aria-label={needsPlaybackTap ? "Tap again to start playback" : isPlaying ? "Pause" : "Play"}
                  title={needsPlaybackTap ? "Tap again to start playback" : undefined}
                >
                  {loading && !needsPlaybackTap ? <Loader2 size={18} className="animate-spin" /> : isPlaying ? <Pause size={18} className="fill-current" /> : <Play size={18} className="fill-current ml-0.5" />}
                </button>
                <button onClick={() => next(false)} data-testid="player-next" disabled={!currentSong} className="text-muted-foreground hover:text-foreground transition-colors disabled:opacity-30 disabled:hover:text-muted-foreground" aria-label="Next">
                  <SkipForward size={18} className="fill-current" />
                </button>
                <button onClick={toggleRepeat} data-testid="player-repeat" disabled={!currentSong}
                  className={`hidden md:block transition-colors ${repeat !== "off" ? "text-[#ff4d70]" : "text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:hover:text-muted-foreground"}`} aria-label="Repeat">
                  {repeat === "one" ? <Repeat1 size={15} /> : <Repeat size={15} />}
                </button>
              </div>

              <div className="hidden md:flex items-center gap-1.5 w-full max-w-[260px]">
                <span className="text-[9px] text-muted-foreground tabular-nums w-7 text-right" data-testid="player-current-time">{formatTime(progress)}</span>
                <Slider value={[progress]} max={dur} step={0.1} onValueChange={(v) => seek(v[0])} className="cursor-pointer flex-1 [&>span:first-child]:h-1 [&>span:first-child]:rounded-full [&>span:last-child]:h-1 [&>span:last-child]:w-1" data-testid="player-progress" />
                <span className="text-[9px] text-muted-foreground tabular-nums w-7 flex items-center gap-1" data-testid="player-duration">
                  {error ? "err" : `-${formatTime(Math.max(0, dur - progress))}`}
                </span>
              </div>
            </div>

            {/* Right: Actions */}
            <div className="flex items-center justify-end gap-1 md:gap-2 w-[32%] md:w-[28%]">
              <button
                onClick={() => handleSetExpanded("lyrics")}
                disabled={!currentSong}
                data-testid="player-lyrics"
                className="p-1.5 md:p-2 rounded-full text-muted-foreground hover:text-foreground transition-colors disabled:opacity-30"
                aria-label="Lyrics"
              >
                <MicVocal size={16} />
              </button>
              <button onClick={toggleQueue} data-testid="player-queue"
                className={`p-1.5 md:p-2 rounded-full transition-colors ${queueOpen ? "text-[#ff4d70]" : "text-muted-foreground hover:text-foreground"}`} aria-label="Queue">
                <ListMusic size={16} />
              </button>
              <div className="hidden md:flex items-center gap-1 w-20">
                <button onClick={toggleMute} data-testid="player-mute" className="p-1 text-muted-foreground hover:text-foreground transition-colors" aria-label="Mute">
                  <VolIcon size={15} />
                </button>
                <Slider value={[muted ? 0 : volume]} max={1} step={0.01} onValueChange={(v) => setVolume(v[0])} className="cursor-pointer flex-1 [&>span:first-child]:h-1 [&>span:first-child]:rounded-full [&>span:last-child]:h-1 [&>span:last-child]:w-1" data-testid="player-volume" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {expanded && activeSong && <NowPlaying song={activeSong} initialTab={typeof expanded === "string" ? expanded : "player"} onClose={() => handleSetExpanded(false)} />}
    </>
  );
}

function NowPlaying({ song, initialTab = "player", onClose }) {
  const {
    currentSong, isPlaying, progress, duration, volume, muted, loading, needsPlaybackTap,
    togglePlay, next, prev, seek, setVolume, toggleMute,
    shuffle, repeat, toggleShuffle, toggleRepeat,
  } = usePlayer();
  const { isFavorite, toggleFavorite } = useData();
  const [mobileTab, setMobileTab] = useState(initialTab === "lyrics" ? "lyrics" : "player");
  
  // Always use the live currentSong if available so skipping tracks immediately updates title, artist, art, and lyrics
  const activeSong = currentSong || song;
  const liked = activeSong && isFavorite(activeSong.id);
  const dur = duration > 0 ? duration : (activeSong?.duration > 0 ? activeSong.duration : 210);
  const VolIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  if (!activeSong) return null;

  return (
    <div className="fixed inset-0 z-[60] bg-[#0c0c0c] text-white animate-fade-in overflow-hidden pointer-events-auto" data-testid="now-playing">
      {/* Apple Music style flowing ambient dynamic color aura */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none select-none">
        {/* Living chromatic color base (ensures vibrant fluid motion even for monochrome or dark covers) */}
        <div
          className="absolute -top-[10%] -left-[10%] w-[75vw] h-[75vw] max-w-[850px] max-h-[850px] rounded-full opacity-60 animate-aura-1"
          style={{
            background: "radial-gradient(circle, rgba(236, 72, 153, 0.75) 0%, rgba(168, 85, 247, 0.45) 50%, transparent 70%)",
            filter: "blur(90px)",
          }}
        />
        <div
          className="absolute -bottom-[15%] -right-[10%] w-[80vw] h-[80vw] max-w-[900px] max-h-[900px] rounded-full opacity-60 animate-aura-2"
          style={{
            background: "radial-gradient(circle, rgba(99, 102, 241, 0.75) 0%, rgba(59, 130, 246, 0.45) 50%, transparent 70%)",
            filter: "blur(90px)",
          }}
        />
        <div
          className="absolute left-[20%] top-[25%] w-[65vw] h-[65vw] max-w-[720px] max-h-[720px] rounded-full opacity-45 animate-aura-3"
          style={{
            background: "radial-gradient(circle, rgba(244, 63, 94, 0.65) 0%, rgba(249, 115, 22, 0.4) 50%, transparent 70%)",
            filter: "blur(85px)",
          }}
        />

        {/* Dynamic artwork extraction orbs with rich blending */}
        <div
          className="absolute -top-[15%] -left-[10%] w-[90vw] h-[90vw] max-w-[1000px] max-h-[1000px] rounded-full opacity-80 mix-blend-screen animate-aura-1"
          style={{
            backgroundImage: `url(${resolveUrl(activeSong.coverUrl)})`,
            backgroundSize: "cover",
            backgroundPosition: "center",
            filter: "blur(85px) saturate(2.2) contrast(1.25)",
          }}
        />
        <div
          className="absolute -bottom-[15%] -right-[10%] w-[95vw] h-[95vw] max-w-[1050px] max-h-[1050px] rounded-full opacity-75 mix-blend-screen animate-aura-2"
          style={{
            backgroundImage: `url(${resolveUrl(activeSong.coverUrl)})`,
            backgroundSize: "cover",
            backgroundPosition: "center",
            filter: "blur(95px) saturate(2.4) contrast(1.25)",
          }}
        />
        <div
          className="absolute left-[15%] top-[10%] w-[70vw] h-[70vw] max-w-[800px] max-h-[800px] rounded-full opacity-50 mix-blend-color-dodge animate-aura-3"
          style={{
            backgroundImage: `url(${resolveUrl(activeSong.coverUrl)})`,
            backgroundSize: "cover",
            backgroundPosition: "center",
            filter: "blur(75px) saturate(2.5) brightness(1.2)",
          }}
        />

        {/* Ambient slow rotating iridescent aura swirl */}
        <div
          className="absolute -inset-[30%] opacity-35 mix-blend-overlay animate-aura-swirl pointer-events-none"
          style={{
            background: "conic-gradient(from 0deg at 50% 50%, rgba(255, 77, 112, 0.4), rgba(139, 92, 246, 0.4), rgba(56, 189, 248, 0.35), rgba(255, 77, 112, 0.4))",
            filter: "blur(100px)",
          }}
        />

        {/* Ambient sheen and subtle dark vignette for crisp text contrast */}
        <div className="absolute inset-[-15%] animate-ambient-sheen opacity-40 mix-blend-soft-light bg-[radial-gradient(circle_at_30%_30%,rgba(255,255,255,0.25),transparent_35%),radial-gradient(circle_at_70%_70%,rgba(255,255,255,0.15),transparent_40%)]" />
        <div className="absolute inset-0 bg-black/40 backdrop-blur-[24px]" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/35 via-transparent to-black/65" />
      </div>


      {/* Top Header Actions */}
      <div className="absolute top-9 sm:top-8 lg:top-8 inset-x-5 sm:inset-x-8 lg:inset-x-12 landscape:max-lg:top-4 landscape:max-lg:inset-x-6 flex items-center justify-between z-20 pointer-events-auto">
        <button onClick={onClose} data-testid="now-playing-close"
          className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-xl text-white flex items-center justify-center transition-all cursor-pointer hover:scale-105" aria-label="Close">
          <ChevronDown size={22} />
        </button>

        {/* Mobile Lyrics Toggle (Only in portrait mode on mobile/tablet, hidden in landscape & desktop) */}
        <button
          onClick={() => setMobileTab((t) => (t === "lyrics" ? "player" : "lyrics"))}
          className={`lg:hidden landscape:hidden flex items-center gap-1.5 px-3 py-1.5 rounded-full backdrop-blur-xl transition-all cursor-pointer text-xs font-semibold ${
            mobileTab === "lyrics" 
              ? "bg-primary text-white shadow-lg shadow-primary/30" 
              : "bg-white/10 hover:bg-white/20 text-white/80"
          }`}
          aria-label="Toggle Lyrics"
        >
          <MicVocal size={14} />
          <span>{mobileTab === "lyrics" ? "Music" : "Lyrics"}</span>
        </button>
      </div>

      <div className="relative z-10 h-full grid grid-cols-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.2fr)] lg:gap-12 xl:gap-16 landscape:max-lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] landscape:max-lg:gap-4 px-4 sm:px-6 md:px-12 lg:px-16 pt-16 sm:pt-20 pb-4 sm:pb-8 lg:py-8 landscape:max-lg:pt-6 landscape:max-lg:pb-3 max-w-[1440px] mx-auto overflow-y-auto lg:overflow-hidden select-none">
        {/* Left: art + controls (Visible on desktop, or when mobileTab === 'player', or in landscape) */}
        <div className={`flex-col items-center lg:items-center xl:items-center justify-center gap-2 sm:gap-5 lg:gap-6 landscape:max-lg:gap-1.5 h-full ${
          mobileTab === "lyrics" ? "hidden lg:flex landscape:flex" : "flex"
        }`}>
          <img
            src={resolveUrl(activeSong.coverUrl)}
            alt={activeSong.title}
            className="w-[68vw] h-[68vw] max-w-[310px] max-h-[310px] sm:max-w-none sm:max-h-none sm:w-80 sm:h-80 md:w-[400px] md:h-[400px] lg:w-[440px] lg:h-[440px] xl:w-[480px] xl:h-[480px] lg:max-h-none lg:max-w-none landscape:max-lg:w-28 landscape:max-lg:h-28 landscape:max-lg:sm:w-32 landscape:max-lg:sm:h-32 rounded-2xl sm:rounded-3xl object-cover shadow-[0_24px_60px_rgba(0,0,0,0.75)] border border-white/15 shrink-0"
          />
          <div className="w-full max-w-[350px] sm:max-w-[400px] lg:max-w-[440px] xl:max-w-[480px] landscape:max-lg:max-w-[340px]">
            <div className="flex items-start justify-between gap-2 lg:gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-base sm:text-2xl md:text-3xl font-bold text-white truncate">{activeSong.title}</h2>
                <p className="text-white/70 text-xs sm:text-sm mt-0.5 truncate">{activeSong.artist}{activeSong.album ? ` — ${activeSong.album}` : ""}</p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button onClick={() => toggleFavorite(activeSong)} className={`p-1.5 sm:p-2 rounded-full transition-colors ${liked ? "text-primary" : "text-white/60 hover:text-white"}`} aria-label="Like">
                  <Heart size={20} className={liked ? "fill-primary" : ""} />
                </button>
                <SongActions
                  song={activeSong}
                  testid="now-playing-more"
                  trigger={
                    <button type="button" className="p-1.5 sm:p-2 rounded-full text-white/60 hover:text-white transition-colors cursor-pointer" aria-label="More options">
                      <MoreHorizontal size={20} />
                    </button>
                  }
                />
              </div>
            </div>
            <div className="w-full flex items-center gap-2 mt-1.5 sm:mt-4 landscape:mt-1">
              <span className="text-[10px] sm:text-xs text-white/60 tabular-nums w-8 sm:w-10 text-right">{formatTime(progress)}</span>
              <Slider value={[progress]} max={dur} step={0.1} onValueChange={(v) => seek(v[0])} className="cursor-pointer flex-1" />
              <span className="text-[10px] sm:text-xs text-white/60 tabular-nums w-8 sm:w-10 text-left">{formatTime(dur)}</span>
            </div>
            <div className="relative z-20 flex items-center justify-center gap-4 sm:gap-7 mt-1.5 sm:mt-4 landscape:mt-1">
              <button type="button" onClick={toggleShuffle} className={shuffle ? "text-primary" : "text-white/60 hover:text-white transition-colors"} aria-label="Shuffle"><Shuffle size={18} className="lg:w-5 lg:h-5" /></button>
              <button type="button" onClick={prev} className="text-white hover:scale-105 active:scale-95 transition-all" aria-label="Previous"><SkipBack size={22} className="fill-current sm:size-[26px] lg:w-[30px] lg:h-[30px]" /></button>
              <button type="button" onClick={togglePlay} className={`w-10 h-10 sm:w-14 sm:h-14 flex items-center justify-center rounded-full bg-white text-black hover:scale-105 active:scale-95 transition-all shadow-none ${needsPlaybackTap ? "ring-4 ring-amber-300/80 animate-pulse" : ""}`} aria-label={needsPlaybackTap ? "Tap again to start playback" : isPlaying ? "Pause" : "Play"}>
                {loading && !needsPlaybackTap ? <Loader2 size={20} className="animate-spin sm:size-[24px] lg:w-[30px] lg:h-[30px]" /> : isPlaying ? <Pause size={20} className="fill-current sm:size-[24px] lg:w-[30px] lg:h-[30px]" /> : <Play size={20} className="fill-current ml-0.5 sm:size-[24px] lg:w-[30px] lg:h-[30px]" />}
              </button>
              <button type="button" onClick={() => next(false)} className="text-white hover:scale-105 active:scale-95 transition-all" aria-label="Next"><SkipForward size={22} className="fill-current sm:size-[26px] lg:w-[30px] lg:h-[30px]" /></button>
              <button type="button" onClick={toggleRepeat} className={repeat !== "off" ? "text-primary" : "text-white/60 hover:text-white transition-colors"} aria-label="Repeat">
                {repeat === "one" ? <Repeat1 size={18} className="lg:w-5 lg:h-5" /> : <Repeat size={18} className="lg:w-5 lg:h-5" />}
              </button>
            </div>
            {needsPlaybackTap && (
              <p className="mt-1.5 text-center text-[11px] sm:text-xs font-medium text-amber-200" role="status">
                Tap Play again to allow audio on this browser
              </p>
            )}
            {/* Full-screen & Mobile Volume Slider - Fully visible across all devices */}
            <div className="w-full flex items-center gap-2 mt-2 sm:mt-4 landscape:mt-1">
              <span className="w-8 sm:w-10 flex justify-end">
                <button type="button" onClick={toggleMute} className="text-white/60 hover:text-white transition-colors p-1 cursor-pointer" aria-label="Mute">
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
              <span className="text-[10px] sm:text-xs text-white/60 tabular-nums w-8 sm:w-10 text-left">
                {Math.round((muted ? 0 : volume) * 100)}%
              </span>
            </div>
          </div>
        </div>

        {/* Right: lyrics (Visible on desktop, or when mobileTab === 'lyrics', or in landscape) */}
        <div className={`h-full overflow-hidden ${
          mobileTab === "lyrics" ? "flex flex-col justify-center" : "hidden lg:block landscape:max-lg:flex landscape:max-lg:flex-col landscape:max-lg:justify-center"
        }`}>
          <Lyrics song={activeSong} />
        </div>
      </div>
    </div>
  );
}
