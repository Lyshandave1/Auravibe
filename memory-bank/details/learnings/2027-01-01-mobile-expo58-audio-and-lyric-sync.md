# Learning: Expo SDK 58 `expo-audio`, Mobile SWR Cache & NetEase `yrc-word-sync` Lyric Parity

> Date: 2027-01-01
> Tags: mobile, expo-58, expo-audio, lyrics-sync, netease, railway, swr-cache

## 1. Expo Go SDK 58 Removed `expo-av`
- **Symptom**: `Uncaught Error: Cannot find native module 'ExponentAV'` when running on Expo Go SDK 58.
- **Fix**: Replaced `expo-av` with `expo-audio` (`useAudioPlayer`, `useAudioPlayerStatus`, `setAudioModeAsync`). Use `player.currentTime` for synchronous JSI reads of `ExoPlayer.currentPosition / 1000.0` instead of waiting on throttled status events.
- **Performance**: Split `PlayerProgressContext` from `PlayerContext` so 60fps progress updates never re-render tabs or lists.

## 2. Mobile vs Desktop Synced Lyrics Drift (Root Cause)
- **Symptom**: On desktop (`localhost:3000`), songs like *Love Story (Taylor’s Version)*, *Cruel Summer*, and *Blinding Lights* synced accurately to vocals, while the mobile app lagged (`+1.20s`) or jumped early (`-4.14s` to `-10.07s`) even after Expo reloads.
- **Root Cause**:
  1. Desktop hit the local backend (`localhost:5000` in PH, low latency to NetEase `music.163.com`), which returned studio-accurate **`yrc-word-sync`** (`Love Story`: `16.24s`).
  2. Mobile was previously hardcoded to Railway (`auravibe-production-3bb1.up.railway.app`). From Railway's US/EU datacenter, NetEase's 2 sequential requests exceeded the `900ms` `graceWait` in `backend/src/services/lyrics.service.ts`, causing Railway to fall back to **LRCLIB** with shifted timestamps (`Love Story`: `17.44s`) and cache them for 30 days.
- **Fix**:
  1. `mobile/src/lib/api.ts`: In `__DEV__`, resolve the local LAN backend (`:5000`) via `Constants.expoConfig?.hostUri` (fallback `10.0.2.2:5000`), and use Railway only in production (`!__DEV__`).
  2. `backend/src/services/lyrics.service.ts`: Increased NetEase `yrc-word-sync` `graceWait` from `900ms` → `2500ms` (and QQ Music `450ms` → `600ms`) so production Railway waits for studio word-sync.
  3. `mobile/src/components/now-playing-modal.tsx`: Matched desktop `Lyrics.tsx` `effectiveSyncOffset` formula, polled JSI `getPreciseTime()` every `60ms`, and kept identical `fontSize: 24, lineHeight: 32` across active and inactive lyric lines so 1-line lyrics never reflow to 2 lines when highlighted.

## 3. Instant Loads & Silent Android Emulator Launch
- **SWR Cache**: Added 2-tier RAM + `AsyncStorage` cache (`mobile/src/lib/cache.ts`) across Home, Search, Library, Artist Profile, and Playlist screens, and removed `?refresh=true` from pull-to-refresh (capped at `2.5s`) so screens load instantly without 15-second waits.
- **Emulator Launch**: On Windows, start `emulator.exe -avd Medium_Phone_API_37.0` via `ProcessStartInfo.CreateNoWindow = $true` so no CMD window pops up.
