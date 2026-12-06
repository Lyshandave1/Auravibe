import { useState } from "react";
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

  const liked = currentSong && isFavorite(currentSong.id);
  const dur = duration || currentSong?.duration || 30;
  const VolIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    <>
      <div
        className="fixed bottom-3 md:bottom-4 left-0 right-0 md:left-56 z-50 px-3 md:px-6 pointer-events-none"
        data-testid="music-player"
      >
        <div className="relative mx-auto max-w-[760px] h-[66px] rounded-[18px] border border-white/10 bg-[#1a1a1a]/90 backdrop-blur-xl shadow-[0_10px_24px_rgba(0,0,0,0.35)] px-2.5 md:px-3 pointer-events-auto overflow-hidden">
          {!currentSong ? (
            <div className="flex h-full items-center justify-center">
              <button
                onClick={togglePlay}
                data-testid="player-playpause"
                className="flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-[#2a2a2a] text-white shadow-[0_6px_18px_rgba(0,0,0,0.25)] transition-transform hover:scale-105"
                aria-label="Play"
              >
                <Play size={18} className="fill-current ml-0.5" />
              </button>
            </div>
          ) : (
            <>
              <div className="md:hidden absolute inset-x-0 top-0">
                <Slider value={[progress]} max={dur} step={0.1} onValueChange={(v) => seek(v[0])} className="cursor-pointer" />
              </div>

              <div className="h-full flex items-center justify-between gap-3 md:gap-4">
                <div className="flex items-center gap-3 min-w-0 w-[32%] md:w-[28%]">
                  <img
                    src={resolveUrl(currentSong.coverUrl) || FALLBACK}
                    alt=""
                    onError={(e) => { e.currentTarget.src = FALLBACK; }}
                    onClick={() => setExpanded(true)}
                    className="w-10 h-10 md:w-11 md:h-11 rounded-lg object-cover shrink-0 shadow-md cursor-pointer hover:opacity-90 transition-opacity"
                    data-testid="player-artwork"
                  />
                  <div className="min-w-0 hidden sm:block">
                    <p className="text-sm font-semibold truncate text-white" data-testid="player-title">{currentSong.title}</p>
                    <p className="text-[11px] text-white/60 truncate">{currentSong.artist}</p>
                  </div>
                  <button
                    onClick={() => toggleFavorite(currentSong)}
                    data-testid="player-like"
                    className={`hidden md:flex p-1.5 rounded-full transition-colors ${liked ? "text-[#ff4d70]" : "text-white/60 hover:text-white"}`}
                    aria-label="Favorite"
                  >
                    <Heart size={15} className={liked ? "fill-[#ff4d70]" : ""} />
                  </button>
                </div>

                <div className="flex flex-col items-center justify-center gap-1.5 flex-1 max-w-[48%]">
                  <div className="flex items-center gap-4 md:gap-5 text-white">
                    <button onClick={toggleShuffle} data-testid="player-shuffle"
                      className={`hidden md:block transition-colors ${shuffle ? "text-[#ff4d70]" : "text-white/70 hover:text-white"}`} aria-label="Shuffle">
                      <Shuffle size={15} />
                    </button>
                    <button onClick={prev} data-testid="player-prev" className="text-white/80 hover:text-white transition-colors" aria-label="Previous">
                      <SkipBack size={18} className="fill-current" />
                    </button>
                    <button
                      onClick={togglePlay}
                      disabled={!currentSong}
                      data-testid="player-playpause"
                      className="w-9 h-9 flex items-center justify-center rounded-full bg-white text-[#121212] shadow-[0_4px_12px_rgba(0,0,0,0.2)] hover:scale-105 transition-transform disabled:opacity-40 disabled:hover:scale-100"
                      aria-label={isPlaying ? "Pause" : "Play"}
                    >
                      {loading ? <Loader2 size={18} className="animate-spin text-[#ff4d70]" /> : isPlaying ? <Pause size={18} className="fill-current" /> : <Play size={18} className="fill-current ml-0.5" />}
                    </button>
                    <button onClick={() => next(false)} data-testid="player-next" className="text-white/80 hover:text-white transition-colors" aria-label="Next">
                      <SkipForward size={18} className="fill-current" />
                    </button>
                    <button onClick={toggleRepeat} data-testid="player-repeat"
                      className={`hidden md:block transition-colors ${repeat !== "off" ? "text-[#ff4d70]" : "text-white/70 hover:text-white"}`} aria-label="Repeat">
                      {repeat === "one" ? <Repeat1 size={15} /> : <Repeat size={15} />}
                    </button>
                  </div>

                  <div className="hidden md:flex items-center gap-1.5 w-full max-w-[260px]">
                    <span className="text-[9px] text-white/60 tabular-nums w-7 text-right" data-testid="player-current-time">{formatTime(progress)}</span>
                    <Slider value={[progress]} max={dur} step={0.1} onValueChange={(v) => seek(v[0])} className="cursor-pointer flex-1 [&>span:first-child]:h-1 [&>span:first-child]:rounded-full [&>span:last-child]:h-1 [&>span:last-child]:w-1" data-testid="player-progress" />
                    <span className="text-[9px] text-white/60 tabular-nums w-7 flex items-center gap-1" data-testid="player-duration">
                      {error ? "err" : `-${formatTime(Math.max(0, dur - progress))}`}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-1 md:gap-2 w-[32%] md:w-[28%]">
                  <button onClick={() => setExpanded(true)} data-testid="player-lyrics" className="hidden md:block p-2 rounded-full text-white/60 hover:text-white transition-colors" aria-label="Lyrics">
                    <MicVocal size={16} />
                  </button>
                  <button onClick={toggleQueue} data-testid="player-queue"
                    className={`p-2 rounded-full transition-colors ${queueOpen ? "text-[#ff4d70]" : "text-white/70 hover:text-white"}`} aria-label="Queue">
                    <ListMusic size={16} />
                  </button>
                  <div className="hidden md:flex items-center gap-1 w-20">
                    <button onClick={toggleMute} data-testid="player-mute" className="p-1 text-white/60 hover:text-white transition-colors" aria-label="Mute">
                      <VolIcon size={15} />
                    </button>
                    <Slider value={[muted ? 0 : volume]} max={1} step={0.01} onValueChange={(v) => setVolume(v[0])} className="cursor-pointer flex-1 [&>span:first-child]:h-1 [&>span:first-child]:rounded-full [&>span:last-child]:h-1 [&>span:last-child]:w-1" data-testid="player-volume" />
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {expanded && currentSong && <NowPlaying song={currentSong} onClose={() => setExpanded(false)} />}
    </>
  );
}

function NowPlaying({ song, onClose }) {
  const { isPlaying, progress, duration, togglePlay, next, prev, seek, shuffle, repeat, toggleShuffle, toggleRepeat } = usePlayer();
  const { isFavorite, toggleFavorite } = useData();
  const liked = isFavorite(song.id);
  const dur = duration || song.duration || 30;

  return (
    <div className="fixed inset-0 z-[60] bg-[#0a0a0a] animate-fade-in overflow-hidden" data-testid="now-playing">
      <div
        className="absolute right-[-20px] top-1/2 h-[320px] w-[320px] -translate-y-1/2 rounded-full opacity-30 blur-[90px]"
        style={{ backgroundImage: `url(${resolveUrl(song.coverUrl)})`, backgroundSize: "cover", backgroundPosition: "center", transform: "translateY(-50%) scale(1.35)" }}
      />
      <div className="absolute inset-0 bg-gradient-to-b from-[#191919]/70 via-[#0d0d0d]/25 to-[#050505]/80" />
      <div className="absolute inset-0 bg-background/10" />
      <button onClick={onClose} data-testid="now-playing-close"
        className="absolute top-6 left-6 w-10 h-10 rounded-full bg-accent/60 backdrop-blur text-foreground flex items-center justify-center hover:bg-accent z-20" aria-label="Close">
        <ChevronDown size={22} />
      </button>

      <div className="relative z-10 h-full grid grid-cols-1 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-0 px-4 md:px-8 py-8 max-w-[1280px] mx-auto">
        {/* Left: art + controls */}
        <div className="flex flex-col items-center lg:items-start justify-center gap-6 lg:pr-4">
          <img src={resolveUrl(song.coverUrl)} alt={song.title} className="w-56 h-56 md:w-72 md:h-72 rounded-2xl object-cover shadow-2xl" />
          <div className="w-full max-w-sm text-center lg:text-left">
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
              <span className="text-xs text-muted-foreground tabular-nums w-10">{formatTime(dur)}</span>
            </div>
            <div className="flex items-center justify-center lg:justify-start gap-7 mt-5">
              <button onClick={toggleShuffle} className={shuffle ? "text-primary" : "text-muted-foreground hover:text-foreground"}><Shuffle size={20} /></button>
              <button onClick={prev} className="text-foreground"><SkipBack size={30} className="fill-current" /></button>
              <button onClick={togglePlay} className="w-14 h-14 flex items-center justify-center text-foreground hover:scale-110 transition-transform">
                {isPlaying ? <Pause size={40} className="fill-current" /> : <Play size={40} className="fill-current ml-1" />}
              </button>
              <button onClick={() => next(false)} className="text-foreground"><SkipForward size={30} className="fill-current" /></button>
              <button onClick={toggleRepeat} className={repeat !== "off" ? "text-primary" : "text-muted-foreground hover:text-foreground"}>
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
