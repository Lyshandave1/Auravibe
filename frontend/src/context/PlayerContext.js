import { createContext, useContext, useState, useEffect, useRef, useCallback } from "react";
import { api, resolveUrl } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { useUI } from "@/context/UIContext";
import { toast } from "sonner";

const PlayerContext = createContext(null);
export const usePlayer = () => useContext(PlayerContext);

export const getPlayableTrackSource = (song) => {
  if (!song) return null;
  if (typeof song.audioUrl === "string" && song.audioUrl.trim()) return "audio";
  if (Array.isArray(song._ytIds) && song._ytIds.length) return "yt";
  return null;
};

const load = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* noop */ } };

export function PlayerProvider({ children }) {
  const { user } = useAuth();
  const { promptSignIn } = useUI();
  const { addHistoryEntry } = useData();

  const audioRef = useRef(null);
  if (!audioRef.current && typeof Audio !== "undefined") audioRef.current = new Audio();
  const ytRef = useRef(null);
  const ytReadyRef = useRef(false);
  const engineRef = useRef("yt"); // 'yt' | 'audio'
  const candidatesRef = useRef({ ids: [], idx: 0 });
  const pendingRef = useRef(null);

  const [queue, setQueue] = useState(() => load("av_queue", []));
  const [currentIndex, setCurrentIndex] = useState(() => load("av_index", -1));
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(() => load("av_volume", 0.8));
  const [muted, setMuted] = useState(() => load("av_muted", false));
  const [shuffle, setShuffle] = useState(() => load("av_shuffle", false));
  const [repeat, setRepeat] = useState(() => load("av_repeat", "off"));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [ytReady, setYtReady] = useState(false);
  const autoplayRef = useRef(true);

  const currentSong = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;
  const currentSongRef = useRef(currentSong);
  currentSongRef.current = currentSong;
  const repeatRef = useRef(repeat); repeatRef.current = repeat;
  const volumeRef = useRef(volume); volumeRef.current = volume;
  const mutedRef = useRef(muted); mutedRef.current = muted;

  useEffect(() => {
    if (!user) {
      setIsPlaying(false);
      try { audioRef.current && audioRef.current.pause(); } catch {}
      try { ytRef.current && ytRef.current.stopVideo(); } catch {}
      setQueue([]);
      setCurrentIndex(-1);
    }
  }, [user]);

  const recordHistory = useCallback((song) => {
    if (!song) return;
    if (addHistoryEntry) addHistoryEntry(song);
    api.post("/history", song).catch(() => {});
  }, [addHistoryEntry]);
  const loadAndPlayRef = useRef(null);

  const hasYtPlayer = useCallback(() => {
    return !!(ytRef.current && typeof ytRef.current.getPlayerState === "function" && typeof ytRef.current.loadVideoById === "function");
  }, []);

  // ---- YouTube IFrame setup ----
  useEffect(() => {
    if (window.YT && window.YT.Player) { initYT(); return; }
    const existing = document.getElementById("yt-iframe-api");
    if (!existing) {
      const tag = document.createElement("script");
      tag.id = "yt-iframe-api";
      tag.src = "https://www.youtube.com/iframe_api";
      document.body.appendChild(tag);
    }
    window.onYouTubeIframeAPIReady = initYT;
    // eslint-disable-next-line
  }, []);

  function initYT() {
    if (!window.YT || !window.YT.Player) return;
    if (ytRef.current) return;
    let host = document.getElementById("yt-player");
    if (!host) {
      host = document.createElement("div");
      host.id = "yt-player";
      host.style.cssText = "position:fixed;bottom:0;right:0;width:200px;height:200px;opacity:0.01;pointer-events:none;z-index:-1;";
      document.body.appendChild(host);
    }
    ytRef.current = new window.YT.Player("yt-player", {
      height: "200", width: "200",
      playerVars: { autoplay: 1, controls: 0, disablekb: 1, playsinline: 1, enablejsapi: 1, origin: window.location.origin },
      events: {
        onReady: () => {
          ytReadyRef.current = true;
          setYtReady(true);
          try { ytRef.current.setVolume((mutedRef.current ? 0 : volumeRef.current) * 100); } catch { /* noop */ }
          if (pendingRef.current) { const s = pendingRef.current; pendingRef.current = null; playViaYT(s); }
        },
        onStateChange: (e) => {
          const st = e.data; // -1 unstarted,0 ended,1 playing,2 paused,3 buffering,5 cued
          if (st === 1) { setIsPlaying(true); setLoading(false); }
          else if (st === 2) setIsPlaying(false);
          else if (st === 3) setLoading(true);
          else if (st === 0) handleEnded();
        },
        onError: () => {
          if (!hasYtPlayer()) return;
          const c = candidatesRef.current;
          if (c && c.ids && c.idx < c.ids.length - 1) {
            c.idx += 1;
            try { ytRef.current.loadVideoById(c.ids[c.idx]); } catch { /* noop */ }
          } else {
            const song = currentSongRef.current;
            if (song && song.audioUrl) { playViaAudio(song); }
            else { handleTrackFailure(song, null); }
          }
        },
      },
    });
  }

  const fetchYtIds = useCallback(async (song) => {
    if (song._ytIds) return song._ytIds;
    try {
      const r = await api.get("/music/youtube", { params: { title: song.title, artist: song.artist } });
      song._ytIds = r.data.ids || [];
      return song._ytIds;
    } catch { return []; }
  }, []);

  const handleTrackFailure = useCallback((song, message = null) => {
    setLoading(false);
    setIsPlaying(false);
    setError(false);
    if (message) toast.warning(message);

    const hasNextTrack = queue.length > currentIndex + 1 || repeatRef.current === "all";
    if (!hasNextTrack) return;

    setCurrentIndex((idx) => {
      let n = idx + 1;
      if (n >= queue.length) {
        if (repeatRef.current === "all") n = 0;
        else return idx;
      }
      const fn = loadAndPlayRef.current;
      if (fn) fn(queue[n]);
      return n;
    });
  }, [currentIndex, queue]);

  const playViaAudio = useCallback((song) => {
    if (!song || !song.audioUrl) {
      handleTrackFailure(song, "Track unavailable, skipping");
      return;
    }
    const audio = audioRef.current;
    engineRef.current = "audio";
    try { if (ytRef.current) ytRef.current.stopVideo(); } catch { /* noop */ }
    audio.src = resolveUrl(song.audioUrl);
    audio.load();
    const p = audio.play();
    if (p && p.catch) p.catch(() => { handleTrackFailure(song, "Track unavailable, skipping"); });
  }, [handleTrackFailure]);

  const activePlayIdRef = useRef(0);

  const playViaYT = useCallback(async (song) => {
    const playId = ++activePlayIdRef.current;
    setError(false); setLoading(true); setProgress(0); setDuration(0);
    try { audioRef.current && audioRef.current.pause(); } catch { /* noop */ }
    
    const ids = await fetchYtIds(song);
    // If user already clicked next again while fetching, ignore this stale response
    if (activePlayIdRef.current !== playId) return;

    if (!ids || !ids.length) {
      if (song.audioUrl) { playViaAudio(song); return; }
      handleTrackFailure(song, null);
      return;
    }
    engineRef.current = "yt";
    candidatesRef.current = { ids, idx: 0 };
    if (!ytReadyRef.current || !hasYtPlayer()) {
      pendingRef.current = song;
      return;
    }
    try {
      ytRef.current.setVolume((mutedRef.current ? 0 : volumeRef.current) * 100);
      ytRef.current.loadVideoById(ids[0], 0);
    } catch {
      if (ids.length > 1) {
        candidatesRef.current.idx = 1;
        try { ytRef.current.loadVideoById(ids[1], 0); } catch {}
      } else if (song.audioUrl) {
        playViaAudio(song);
      } else {
        handleTrackFailure(song, null);
      }
    }
  }, [fetchYtIds, handleTrackFailure, hasYtPlayer, playViaAudio]);

  const loadAndPlay = useCallback((song) => {
    if (!user) {
      promptSignIn();
      return;
    }
    if (!song) return;
    const playableSource = getPlayableTrackSource(song);
    if (!playableSource) {
      handleTrackFailure(song, null);
      return;
    }
    setError(false); setLoading(true); setProgress(0);
    if (song.source === "upload") { setDuration(0); playViaAudio(song); }
    else playViaYT(song);
  }, [user, promptSignIn, handleTrackFailure, playViaAudio, playViaYT]);

  // Safely record history in background effect when current song changes
  useEffect(() => {
    if (currentSong && user && isPlaying) {
      recordHistory(currentSong);
    }
  }, [currentSong?.id, user, isPlaying, recordHistory]);

  useEffect(() => {
    loadAndPlayRef.current = loadAndPlay;
  }, [loadAndPlay]);

  // ---- transport ----
  const playSong = useCallback((song, list = null, index = null) => {
    if (!user) { promptSignIn(); return; }
    if (list && list.length) {
      const idx = index != null ? index : list.findIndex((s) => s.id === song.id);
      const i = idx >= 0 ? idx : 0;
      setQueue(list); setCurrentIndex(i); loadAndPlay(list[i]);
    } else {
      setQueue([song]); setCurrentIndex(0); loadAndPlay(song);
    }
  }, [loadAndPlay, user, promptSignIn]);

  const playCollection = useCallback((list, startIndex = 0, doShuffle = false) => {
    if (!user) { promptSignIn(); return; }
    if (!list || !list.length) return;
    let finalList = list, idx = startIndex;
    if (doShuffle) {
      const first = list[startIndex];
      const rest = list.filter((_, i) => i !== startIndex);
      for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
      finalList = [first, ...rest]; idx = 0; setShuffle(true);
    }
    setQueue(finalList); setCurrentIndex(idx); loadAndPlay(finalList[idx]);
  }, [loadAndPlay, user, promptSignIn]);

  const togglePlay = useCallback(() => {
    if (!user) { promptSignIn(); return; }
    if (!currentSong) return;
    if (engineRef.current === "yt") {
      const yt = ytRef.current;
      if (!yt || typeof yt.getPlayerState !== "function" || !ytReadyRef.current) {
        loadAndPlay(currentSong);
        return;
      }
      try {
        const st = yt.getPlayerState();
        if (st === 1) {
          setIsPlaying(false);
          yt.pauseVideo();
        } else if (st === 2 || st === 5 || st === -1) {
          setIsPlaying(true);
          yt.playVideo();
        } else {
          loadAndPlay(currentSong);
        }
      } catch {
        loadAndPlay(currentSong);
      }
    } else {
      const audio = audioRef.current;
      if (!audio || !audio.src) {
        loadAndPlay(currentSong);
      } else if (audio.paused) {
        setIsPlaying(true);
        audio.play().catch(() => {
          setIsPlaying(false);
          setError(true);
        });
      } else {
        setIsPlaying(false);
        audio.pause();
      }
    }
  }, [user, promptSignIn, currentSong, loadAndPlay]);

  const playIndex = useCallback((idx) => {
    if (!user) { promptSignIn(); return; }
    if (idx < 0 || idx >= queue.length) return;
    setCurrentIndex(idx); loadAndPlay(queue[idx]);
  }, [user, promptSignIn, queue, loadAndPlay]);

  const next = useCallback((auto = false) => {
    setCurrentIndex((idx) => {
      if (!queue.length) return idx;
      let n = idx + 1;
      if (n >= queue.length) {
        if (auto && repeatRef.current !== "all") {
          setIsPlaying(false);
          return idx;
        }
        n = 0; // Seamlessly loop to start on manual next
      }
      loadAndPlay(queue[n]);
      return n;
    });
  }, [queue, loadAndPlay]);

  const prev = useCallback(() => {
    const curTime = engineRef.current === "yt" ? (ytRef.current && typeof ytRef.current.getCurrentTime === "function" ? (ytRef.current.getCurrentTime() || 0) : 0) : (audioRef.current?.currentTime || 0);
    if (curTime > 3) {
      if (engineRef.current === "yt") {
        const yt = ytRef.current;
        if (yt && typeof yt.seekTo === "function") yt.seekTo(0, true);
      } else if (audioRef.current) {
        audioRef.current.currentTime = 0;
      }
      return;
    }
    setCurrentIndex((idx) => {
      if (!queue.length) return idx;
      let p = idx - 1;
      if (p < 0) p = queue.length - 1; // Seamlessly wrap to last song
      loadAndPlay(queue[p]);
      return p;
    });
  }, [queue, loadAndPlay]);

  const seek = useCallback((time) => {
    if (engineRef.current === "yt") {
      const yt = ytRef.current;
      if (yt && typeof yt.seekTo === "function") { yt.seekTo(time, true); setProgress(time); }
    } else {
      const a = audioRef.current; if (a && !isNaN(a.duration)) { a.currentTime = time; setProgress(time); }
    }
  }, []);

  const setVolume = useCallback((v) => { setVolumeState(v); if (v > 0 && muted) setMuted(false); }, [muted]);
  const toggleMute = useCallback(() => setMuted((m) => !m), []);
  const toggleShuffle = useCallback(() => setShuffle((s) => !s), []);
  const toggleRepeat = useCallback(() => setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off")), []);

  const handleEnded = useCallback(() => {
    if (repeatRef.current === "one") {
      if (engineRef.current === "yt") {
        const yt = ytRef.current;
        if (yt && typeof yt.seekTo === "function") {
          yt.seekTo(0, true);
          if (typeof yt.playVideo === "function") yt.playVideo();
        }
      } else if (audioRef.current) {
        audioRef.current.currentTime = 0;
        audioRef.current.play();
      }
      return;
    }
    if (!autoplayRef.current) { setIsPlaying(false); return; }
    next(true);
  }, [next]);

  const addToQueue = useCallback((song) => {
    if (!user) { promptSignIn(); return; }
    setQueue((q) => (q.some((s) => s.id === song.id) ? q : [...q, song]));
    toast.success("Added to queue", { description: song.title });
  }, [user, promptSignIn]);

  const playNext = useCallback((song) => {
    if (!user) { promptSignIn(); return; }
    setQueue((q) => {
      const filtered = q.filter((s) => s.id !== song.id);
      const at = currentIndex + 1;
      return [...filtered.slice(0, at), song, ...filtered.slice(at)];
    });
    toast.success("Playing next", { description: song.title });
  }, [currentIndex, user, promptSignIn]);

  const removeFromQueue = useCallback((index) => {
    setQueue((q) => q.filter((_, i) => i !== index));
    setCurrentIndex((idx) => (index < idx ? idx - 1 : idx));
  }, []);

  const reorderQueue = useCallback((from, to) => {
    setQueue((q) => { const a = [...q]; const [m] = a.splice(from, 1); a.splice(to, 0, m); return a; });
  }, []);

  const clearQueue = useCallback(() => {
    try { if (engineRef.current === "yt") ytRef.current?.stopVideo(); else audioRef.current?.pause(); } catch { /* noop */ }
    setQueue([]); setCurrentIndex(-1); setIsPlaying(false);
  }, []);

  // HTML5 audio events
  useEffect(() => {
    const audio = audioRef.current; if (!audio) return;
    const onTime = () => { if (engineRef.current === "audio") setProgress(audio.currentTime); };
    const onMeta = () => { if (engineRef.current === "audio") { setDuration(audio.duration || 0); setLoading(false); } };
    const onPlay = () => { if (engineRef.current === "audio") setIsPlaying(true); };
    const onPause = () => { if (engineRef.current === "audio") setIsPlaying(false); };
    const onEnded = () => { if (engineRef.current === "audio") handleEnded(); };
    const onErr = () => { if (engineRef.current === "audio") { const song = currentSongRef.current; if (song && song.audioUrl) { handleTrackFailure(song, "Track unavailable, skipping"); } else { setError(false); setLoading(false); setIsPlaying(false); } } };
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("error", onErr);
    return () => {
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("error", onErr);
    };
  }, [handleEnded, handleTrackFailure]);

  // YT progress polling
  useEffect(() => {
    const id = setInterval(() => {
      if (engineRef.current === "yt" && ytReadyRef.current && hasYtPlayer()) {
        try {
          const st = ytRef.current.getPlayerState();
          if (st === 1) {
            setProgress(ytRef.current.getCurrentTime() || 0);
            const d = ytRef.current.getDuration() || 0;
            const officialDur = currentSongRef.current?.duration || 0;
            if (officialDur > 0) {
              setDuration(officialDur);
            } else if (d > 0) {
              setDuration(d);
            }
          }
        } catch { /* noop */ }
      }
    }, 300);
    return () => clearInterval(id);
  }, [hasYtPlayer]);

  // volume sync
  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = muted ? 0 : volume;
    if (ytRef.current && ytReady) { try { if (muted) ytRef.current.mute(); else ytRef.current.unMute(); ytRef.current.setVolume(volume * 100); } catch { /* noop */ } }
  }, [volume, muted, ytReady]);

  useEffect(() => { save("av_volume", volume); }, [volume]);
  useEffect(() => { save("av_muted", muted); }, [muted]);
  useEffect(() => { save("av_shuffle", shuffle); }, [shuffle]);
  useEffect(() => { save("av_repeat", repeat); }, [repeat]);
  useEffect(() => { save("av_queue", queue); }, [queue]);
  useEffect(() => { save("av_index", currentIndex); }, [currentIndex]);

  const setAutoplay = useCallback((v) => { autoplayRef.current = v; }, []);

  return (
    <PlayerContext.Provider value={{
      audioRef, queue, currentIndex, currentSong, isPlaying, progress, duration,
      volume, muted, shuffle, repeat, loading, error,
      playSong, playCollection, playIndex, togglePlay, next, prev, seek,
      setVolume, toggleMute, toggleShuffle, toggleRepeat,
      addToQueue, playNext, removeFromQueue, reorderQueue, clearQueue, setAutoplay,
    }}>
      {children}
    </PlayerContext.Provider>
  );
}
