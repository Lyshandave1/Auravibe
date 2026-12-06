import { useState, useEffect } from "react";
import { Slider } from "@/components/ui/slider";
import {
  Play, Pause, SkipBack, SkipForward, Shuffle, Repeat, Repeat1,
  Volume2, Volume1, VolumeX, ListMusic, Heart, Loader2, MicVocal, ChevronDown,
} from "lucide-react";
import { usePlayer } from "@/context/PlayerContext";
import { useData } from "@/context/DataContext";
import { useUI } from "@/context/UIContext";
import { resolveUrl } from "@/lib/api";
import { formatTime } from "@/lib/format";
import { Lyrics } from "@/components/Lyrics";

const FALLBACK = "https://images.unsplash.com/photo-1614680376573-df3480f0c6ff?w=200&q=80";

export function MusicPlayer() {
  const {
    currentSong, isPlaying, progress, duration, volume, muted, shuffle, repeat, loading, error,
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
                  <button
                    onClick={() => toggleFavorite(currentSong)}
                    data-testid="player-like"
                    className={`hidden md:flex p-1.5 rounded-full transition-colors ${liked ? "text-[#ff4d70]" : "text-muted-foreground hover:text-foreground"}`}
                    aria-label="Favorite"
                  >
                    <Heart size={15} className={liked ? "fill-[#ff4d70]" : ""} />
                  </button>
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
                  className="w-10 h-10 flex items-center justify-center rounded-full bg-foreground text-background shadow-[0_4px_12px_rgba(0,0,0,0.15)] hover:scale-105 transition-transform"
                  aria-label={isPlaying ? "Pause" : "Play"}
                >
                  {isPlaying ? <Pause size={18} className="fill-current" /> : <Play size={18} className="fill-current ml-0.5" />}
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
              <button onClick={() => handleSetExpanded(true)} disabled={!currentSong} data-testid="player-lyrics" className="hidden md:block p-2 rounded-full text-muted-foreground hover:text-foreground transition-colors disabled:opacity-30" aria-label="Lyrics">
                <MicVocal size={16} />
              </button>
              <button onClick={toggleQueue} data-testid="player-queue"
                className={`p-2 rounded-full transition-colors ${queueOpen ? "text-[#ff4d70]" : "text-muted-foreground hover:text-foreground"}`} aria-label="Queue">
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

      {expanded && activeSong && <NowPlaying song={activeSong} onClose={() => handleSetExpanded(false)} />}
    </>
  );
}

function NowPlaying({ song, onClose }) {
  const { isPlaying, progress, duration, togglePlay, next, prev, seek, shuffle, repeat, toggleShuffle, toggleRepeat } = usePlayer();
  const { isFavorite, toggleFavorite } = useData();
  const liked = isFavorite(song.id);
  const dur = duration > 0 ? duration : (song.duration > 0 ? song.duration : 210);

  return (
    <div className="fixed inset-0 z-[60] bg-[#0c0c0c] animate-fade-in overflow-hidden pointer-events-auto" data-testid="now-playing">
      {/* Apple Music style flowing ambient dynamic color aura */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none select-none">
        <div
          className="absolute -top-[20%] -left-[15%] w-[90vw] h-[90vw] max-w-[1000px] max-h-[1000px] rounded-full blur-[120px] opacity-75 animate-aura-1"
          style={{
            backgroundImage: `url(${resolveUrl(song.coverUrl)})`,
            backgroundSize: "cover",
            backgroundPosition: "center",
            filter: "saturate(1.8) contrast(1.2)",
          }}
        />
        <div
          className="absolute -bottom-[20%] -right-[15%] w-[95vw] h-[95vw] max-w-[1050px] max-h-[1050px] rounded-full blur-[140px] opacity-70 animate-aura-2"
          style={{
            backgroundImage: `url(${resolveUrl(song.coverUrl)})`,
            backgroundSize: "cover",
            backgroundPosition: "center",
            filter: "saturate(2) contrast(1.2)",
          }}
        />
        <div className="absolute inset-0 bg-black/25 backdrop-blur-[60px]" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-transparent to-black/40" />
      </div>

      <button onClick={onClose} data-testid="now-playing-close"
        className="absolute top-6 left-6 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 backdrop-blur-xl text-white flex items-center justify-center transition-all z-20" aria-label="Close">
        <ChevronDown size={22} />
      </button>

      <div className="relative z-10 h-full grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-8 px-6 md:px-12 py-8 max-w-[1360px] mx-auto">
        {/* Left: art + controls */}
        <div className="flex flex-col items-center lg:items-start justify-center gap-6 lg:pr-6">
          <img src={resolveUrl(song.coverUrl)} alt={song.title} className="w-72 h-72 sm:w-80 sm:h-80 md:w-[440px] md:h-[440px] rounded-3xl object-cover shadow-[0_24px_60px_rgba(0,0,0,0.75)] border border-white/10" />
          <div className="w-full max-w-[440px]">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-2xl md:text-3xl font-bold text-foreground truncate">{song.title}</h2>
                <p className="text-muted-foreground mt-1 truncate">{song.artist}{song.album ? ` — ${song.album}` : ""}</p>
              </div>
              <button onClick={() => toggleFavorite(song)} className={`shrink-0 p-2 ${liked ? "text-primary" : "text-muted-foreground hover:text-foreground"}`} aria-label="Like">
                <Heart size={22} className={liked ? "fill-primary" : ""} />
              </button>
            </div>
            <div className="w-full flex items-center gap-2 mt-4">
              <span className="text-xs text-muted-foreground tabular-nums w-10 text-right">{formatTime(progress)}</span>
              <Slider value={[progress]} max={dur} step={0.1} onValueChange={(v) => seek(v[0])} className="cursor-pointer flex-1" />
              <span className="text-xs text-muted-foreground tabular-nums w-10 text-left">{formatTime(dur)}</span>
            </div>
            <div className="relative z-20 flex items-center justify-center gap-7 mt-5">
              <button type="button" onClick={toggleShuffle} className={shuffle ? "text-primary" : "text-muted-foreground hover:text-foreground"}><Shuffle size={20} /></button>
              <button type="button" onClick={prev} className="text-foreground"><SkipBack size={30} className="fill-current" /></button>
              <button type="button" onClick={togglePlay} className="w-14 h-14 flex items-center justify-center text-foreground hover:scale-110 transition-transform">
                {isPlaying ? <Pause size={40} className="fill-current" /> : <Play size={40} className="fill-current ml-1" />}
              </button>
              <button type="button" onClick={() => next(false)} className="text-foreground"><SkipForward size={30} className="fill-current" /></button>
              <button type="button" onClick={toggleRepeat} className={repeat !== "off" ? "text-primary" : "text-muted-foreground hover:text-foreground"}>
                {repeat === "one" ? <Repeat1 size={20} /> : <Repeat size={20} />}
              </button>
            </div>
          </div>
        </div>

        {/* Right: lyrics */}
        <div className="hidden lg:block h-full overflow-hidden">
          <Lyrics song={song} />
        </div>
      </div>
    </div>
  );
}
