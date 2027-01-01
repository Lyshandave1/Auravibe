# Progress

<!-- MACHINE_BLOCK_START -->
## Completed
- [x] **Web & Backend Full-System Polish (Pushed to GitHub `main` @ `59d187a`)**
  - Typography, 1x DPI ClearType readability, eye-friendly slate Light Mode, `::selection` fix, large-monitor & mobile layouts across all web modules, 100% animated Now Playing background, and backend OWASP A05 error sanitization + rate limiting.
- [x] **React Native + Expo SDK 58 Mobile App (`mobile/`) — 100% Live Backend Integration**
  - Built complete Expo Router app (`mobile/src/app/`) with zero hardcoded/fake data: Home (`(tabs)/index.tsx`), Search (`(tabs)/search.tsx`), Library (`(tabs)/library.tsx`), Profile (`(tabs)/profile.tsx`), Artist Profile (`artist/[name].tsx`), Mix Detail (`mix/[id].tsx`), Section Detail (`section/[id].tsx`), Playlist (`playlist/[id].tsx`), Top Artists (`top-artists.tsx`), Settings (`settings.tsx`), Subscription (`subscription.tsx`).
  - Core modules: `mobile/src/lib/api.ts` (auto-routes `__DEV__` to local `:5000` LAN backend, production to Railway), `mobile/src/lib/cache.ts` (2-tier RAM + AsyncStorage SWR cache for instant zero-spinner screen loads), `mobile/src/context/player-context.tsx` (`expo-audio` with split `PlayerProgressContext`, instant CloudMaster streaming + `prewarmTracks`, 12s watchdog, synchronous JSI `getPreciseTime()`), `mobile/src/context/sheet-context.tsx` & `song-action-sheet.tsx` (zero-rerender GPU-composited borderless bottom sheets with auto `Keyboard.dismiss()`).
  - UI & Performance polish: lightweight native `TouchableOpacity` (`tap.tsx`, zero sinking scale), custom 60fps `ToggleSwitch` (`toggle-switch.tsx`, `interactive={false}` for full-row taps), virtualized `FlatList` + `React.memo` rows on Artist, Search, Library, Mix, and Section screens, curved cinematic Hero headers (consistent Dark & Light Mode), zero white-flash transitions (`@react-navigation/native` `ThemeProvider` + `expo-system-ui` + 180ms keyboard-close dock reveal), swipeable 18-song Quick Picks + pre-warmed real-track Featured Banner, instant cached Search with `AbortController`, and `song-sheet-bus.ts` (eliminated Metro require cycle & replaced all 14 native `Alert.alert` calls).
  - Real-data & cross-platform parity: removed synthetic fan multipliers/fallbacks in `backend/src/services/music.service.ts` (exact live Deezer `nb_fan`), reset playlist cover on last-song removal in `backend/src/routes/user.routes.ts`, removed redundant `Songs` tab on **both** Mobile (`mobile/src/app/(tabs)/library.tsx`) & Desktop (`frontend/src/pages/Library.tsx`) leaving 5 tabs, strictly real followed artists only on Library Artists tab, desktop-matched Playlist detail + Edit Playlist modal + `⋯` actions (Edit, Add to Queue, Share, Delete, Remove from Playlist), unified monochrome Profile/Settings icons + real live stats + `saveHistory` enforced in `recordPlay`, bounded 200-entry RAM cache + `clearUserCache()` on logout.
- [x] **Mobile vs Desktop Synced Lyrics Parity Fix** (`mobile/src/lib/api.ts`, `mobile/src/components/now-playing-modal.tsx`, `backend/src/services/lyrics.service.ts`)
  - Fixed consistent lyric line wrapping (`fontSize: 24, lineHeight: 32` for both active & inactive lines — no 1-line→2-line jump) and crisp non-blurry white active/past/upcoming opacities (`1 / 0.56 / 0.72`).
  - Synced `now-playing-modal.tsx` to 60ms JSI `getPreciseTime()` clock + exact desktop `Lyrics.tsx` `effectiveSyncOffset` formula.
  - Fixed root cause of mobile lag (e.g., *Love Story (Taylor’s Version)*): routed Expo `__DEV__` to local `:5000` backend and increased NetEase `yrc-word-sync` `graceWait` in `backend/src/services/lyrics.service.ts` from `900ms` → `2500ms` (QQ Music `450ms` → `600ms`) so Railway cloud servers wait for studio word-sync instead of falling back to shifted LRCLIB timestamps.
- [x] **100% Native In-App Google Sign-In, Cardless Icons & Standalone Release APK** (`mobile/src/context/auth-context.tsx`, `mobile/app.json`, `mobile/android/`, `backend/src/services/auth.service.ts`)
  - Configured `@react-native-google-signin/google-signin` + Firebase Android (`mobile/google-services.json`, `com.auravibe.mobile`) + synced user's `debug.keystore` to `mobile/android/app/debug.keystore` + whitelisted Firebase Web Client ID in `backend/src/services/auth.service.ts`.
  - Generated pure **cardless transparent Auravibe 7-bar waveform** app icons (`mobile/assets/*` & `mipmap-*/ic_launcher*.png`, removed adaptive box XMLs), built standalone `arm64-v8a` Release APK (`37.72 MB`, served on LAN `:8088`), and fixed Android 17 Emulator stuck Splash Screen via `windowDisablePreview` + `-no-snapshot-load` cold boot.
  - **Final Native In-App Google Sign-In**: Removed all Quick Demo Account flows (`DEMO_HITS=0`), kept `TurboModuleRegistry.get("RNGoogleSignin")` guard, added `GoogleSignin.getTokens()` fallback and clear user-facing error sheets, and rebuilt the final standalone `arm64-v8a` Release APK (`37.99 MB` with `CMAKE_OBJECT_PATH_MAX=220`).
- [x] **Backend ~9ms Instant Audio Engine** (`backend/src/services/youtube.service.ts`, `.gitignore`)
  - Added **Layer 3b** in `resolveDirectAudioStream`: when `"cloudmaster"` misses JioSaavn/NetEase/SoundCloud (e.g. OPM / YouTube-exclusive tracks like *Rapstar — Flow-G*, *Gento — SB19*), automatically resolves YouTube `videoId` and extracts direct AAC stream via `resolveViaVisionOsInnertube`, caching for 3h (`10800s`).
  - Added **15-min JioSaavn mirror circuit breaker** (`saavnMirrorCircuitBrokenUntil`) on HTTP `402`/`403`/`429`.
  - Expanded `prewarmCloudMasterTracks` (`4` → `12` tracks, `2` → `4` parallel workers, active-screen priority at front of bounded 28-item queue).
  - Wired optional authenticated YouTube cookies (`loadYoutubeAuthCookies()` reading gitignored `backend/yt-cookies.txt` or env vars + `SAPISIDHASH` header & `yt-dlp --cookies`). Verified `*cookies*.txt` & `yt-cookies.txt` gitignored.
  - Live benchmarks: *Rapstar* `404` + 12s hang → `206` in **`9ms`** warm; *Gento* `206` in `0.89s` cold / **`7.9ms`** warm.
- [x] **Mobile Zero-Bounce Seek, Lock Screen Media Widget, Roaming Orb, In-App WebView & App-Wide Pre-Warming** (`mobile/src/`)
  - **Zero-Bounce Seek & 0-Rerender Controls** (`player-context.tsx`, `now-playing-modal.tsx`, `mini-player.tsx`): Added `optimisticSeek` (`>= 220ms` & `< 0.75s` settle), `<Slider tapToSeek />`, isolated `NowPlayingScrubber` & `MiniProgressBar` (`React.memo`), `350ms`-deferred `recordPlay`, `4.5s` fallback watchdog.
  - **Persistent Background Playback & Lock Screen / Control Center Widget** (`player-context.tsx`, `mobile/app.json`): Enabled `enableBackgroundPlayback: true`, `interruptionMode: "doNotMix"`, and `player.setActiveForLockScreen(true, metadata, { showSeekForward: true, showSeekBackward: true })` on play/track change (kept active even while paused).
  - **Now Playing Calm 4-Edge Roaming Orb** (`now-playing-modal.tsx`): `190×190` (`borderRadius: 95`) `depthCloud` with two independent 60fps GPU sine loops (`orbX`: `7.8s`, `-130 → +130`; `orbY`: `5.9s`, `-230 → +230`).
  - **App-Wide Pre-Warming & Prefetching**: 15-min deduplicated `prewarmTracks` (max 200 entries) across Home (`index.tsx` + `React.memo` cards), Library (`library.tsx` — all 5 tabs + ID/`title::artist` dedup + status bar inset fix + clear filter on tab switch), Search (`search.tsx` — top-6 category prefetch, `lastImmediateQueryRef` anti-double-fetch, fixed `mySeq` race), Artist Profile (`artist/[name].tsx`), Playlist (`playlist/[id].tsx`), Mix (`mix/[id].tsx`), and Section (`section/[id].tsx`).
  - **100% In-App WebView Modal** (`components/in-app-browser-modal.tsx`, `subscription.tsx`, `settings.tsx`): Installed `react-native-webview` for Stripe Checkout, Manage Billing Portal, in-app Cancel Subscription, Privacy Policy, and Terms of Service (replacing `Linking.openURL` & stuck Chrome Custom Tabs).
- [x] **Desktop Web Instant Pre-Warm & SWR Upgrades** (`frontend/src/`)
  - Created `frontend/src/lib/prewarm.ts` (`prewarmDesktopTracks`, 15-min TTL, max 200 entries).
  - Upgraded `Home.tsx` (top-10 pre-warm + top-4 Top Artists prefetch), `Search.tsx` (`sessionStorage` + RAM cache + top-6 Browse Categories prefetch + top-8 song pre-warm + top-2 artist prefetch), `Library.tsx` (ID + `title::artist` dedup on `recentSongs` + per-tab pre-warm & artist prefetch), `PlaylistView.tsx` (fixed SWR `if (!cached) setLoading(true)` + top-8 pre-warm), `SectionView.tsx` (fixed stale `av_home_feed_v17` → `av_home_feed_v18` + top-8 pre-warm), and `ArtistProfile.tsx` (top-8 pre-warm).

## Verification Status (2027-01-01)
- Backend `npx tsc --noEmit`: PASS (exit 0)
- Frontend `npx tsc --noEmit`: PASS (exit 0)
- Mobile `npx tsc --noEmit`: PASS (exit 0)
- Source JS/JSX check (`frontend/src`, `backend/src`, `mobile/src`): PASS (`0` files)
- Standalone `arm64-v8a` Release APK: PASS (`37.72 MB`, served on LAN `:8088`)
- Live Backend Stream Benchmarks: PASS (*Rapstar* `9ms` warm, *Gento* `7.9ms` warm)
- Android Studio Emulator (`Medium_Phone_API_37.0`, `emulator-5554`): Cold-booted silently, running Expo Go (`exp://192.168.100.6:8081`)

## Pending / Next
- [ ] User verifies Lock Screen media widget, instant playback, and Desktop web instant module loads
- [ ] Re-enable native in-app Google Sign-In UI on mobile when moving back from Expo Go to Dev Client / Release APK
- [ ] Commit & push `backend/src/`, `frontend/src/`, and `mobile/` to GitHub/Railway/Vercel only when user explicitly asks

## Known Issues
| ID | Issue | Priority |
|----|-------|----------|
| — | None currently blocking | — |
<!-- MACHINE_BLOCK_END -->

<!-- USER_BLOCK_START -->
## Notes
<!-- User-editable section -->
<!-- USER_BLOCK_END -->
