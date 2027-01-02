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

- [x] **57 Logical Atomic Commits Pushed to GitHub `main` (`59d187a..205f259`) & Hosting Setup (2027-01-02)**
  - Fixed `frontend/src/pages/PlaylistView.tsx` ESLint `react-hooks/exhaustive-deps` warnings (`hasCachedRef` + `localSongs` dep + `useRef`) so Vercel `CI=true npm run build` passes cleanly (`Compiled successfully.`, `0` warnings).
  - Added `local.properties` to `.gitignore`; split all genuine changes across `.gitignore`, `backend/src/`, `frontend/src/`, `mobile/`, and `memory-bank/` into 57 clean conventional commits and pushed to `origin/main` (strictly excluding `backend/.env`, `docker-compose.yml`, `backend/yt-cookies.txt`, `local.properties`, `debug.keystore`, `mobile/.claude/`).
  - Verified **Vercel Live Web** (`https://auravibe-app.vercel.app`) → **`HTTP 200`**.
  - Authenticated **Railway CLI** via Chrome (`railway login --browserless`), linked `backend/`, and securely set `YOUTUBE_COOKIES_B64` (`--stdin --skip-deploys`). Live Railway backend (`auravibe-production-3bb1.up.railway.app/api/health`) is online (`200 healthy`, still on `59d187a`) while Railway Free/Trial deployments are temporarily paused.
- [x] **Mobile `v1.1.1` (`versionCode 3`) — Firebase IDP Google Sign-In, Always-Visible Switch Account, Lock Screen Seek Bar & Clean APK (2027-01-02)**
  - **Firebase IDP Exchange** (`mobile/src/context/auth-context.tsx`): Added `exchangeGoogleTokenForFirebase()` (`identitytoolkit.googleapis.com/v1/accounts:signInWithIdp`) to convert Android's native Google ID token into a Firebase ID token matching Desktop web auth 100%, fixing `Unable to verify authentication token` even against the paused/older live Railway backend.
  - **Always-Visible Switch Account** (`mobile/src/app/(tabs)/profile.tsx`): Kept `Switch Account` permanently visible in `Account & Settings` alongside `Sign In with Google` / `Sign Out`.
  - **Lock Screen Seek Bar & Persistent Audio Focus** (`mobile/src/context/player-context.tsx`): Configured `useAudioPlayer(null, { updateInterval: 200, keepAudioSessionActive: true })`, `interruptionMode: "doNotMixPersistent"`, `isLiveStream: false`, and one-shot `MediaSession` re-hydration when `status.isLoaded && status.duration > 1` so ExoPlayer exposes track duration and scrubbing on the Lock Screen.
  - **Clean Manifest & `v1.1.1` Release APK**: Stripped unused sensitive permissions (`RECORD_AUDIO`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `SYSTEM_ALERT_WINDOW` via `tools:node="remove"`), removed leftover adaptive icon layer files, set `CMAKE_OBJECT_PATH_MAX=220`, bumped to `v1.1.1` (`versionCode 3`), built `arm64-v8a` Release APK (`37.96 MB`), and published on LAN (`http://192.168.100.6:8088/auravibe-mobile.apk`).

- [x] **Railway Live Deployment (`5107e31b`), Repo Cleanup & Mobile `v1.1.4` (`versionCode 6`) (2027-01-02)**
  - **Railway Live Deploy**: Deployed backend (`5107e31b`) with `sanitizeErrorDetail(error)` on `502` audio proxy and `.railwayignore` excluding `*cookies*.txt`. Live benchmarks: *24K Magic* `52ms`, *Rapstar* `50ms`, *GENTO* `56ms`, YouTube-exclusive *Gento Live Wish Bus* `HTTP 206` (`cloudmaster-innertube-aac`, `24` active cookies).
  - **Native `useAudioPlaylist` Lock Screen & Control Center** (`mobile/src/context/player-context.tsx`): Migrated from single-track `useAudioPlayer` to `useAudioPlaylist` (`supportsNextTrack = true`, `supportsPreviousTrack = true`, `loop: "all"`, `isLiveStream: false`), enabling bright white `|<` / `⏸/▶` / `>|`, draggable Lock Screen seek bar + timestamps, native locked auto-next (`trackChanged`), filtered `playSong`, and pure React 19 `addToQueue`.
  - **Android `POST_NOTIFICATIONS` & Clean Adaptive Icon**: Added `POST_NOTIFICATIONS` (`AndroidManifest.xml`, `mobile/app.json`) + runtime `requestNotificationPermissionsAsync()` (`player-context.tsx`, `settings.tsx`), stripped `USE_BIOMETRIC` & `USE_FINGERPRINT`, and created pure `#FFFFFF` Adaptive Icon (`mipmap-anydpi-v26/ic_launcher*.xml`) removing the Transsion App Security Scan maroon box.
  - **Repo Cleanup & 16 Additional Atomic Commits Pushed to GitHub `main` (`205f259..5173d95`, 73 total)**: Removed unused `frontend/src/components/MobileNav.tsx`, `design_guidelines.json`, root `local.properties`, `mobile/.claude/`, `backend/dist/`, `.vercel/`, and unused `expo-web-browser` plugin; pushed 16 clean logical commits to `origin/main` (strictly excluding local-only `backend/.env` and `docker-compose.yml`).
  - Built & verified standalone `arm64-v8a` Release APK (`v1.1.4`, `39.43 MB`, `HTTP 200` on LAN `:8088`).

- [x] **Universal Mobile APK (`v1.1.9`, `versionCode 11`), Native Media3/ExoPlayer Patches, Ko-fi \$1 Donation, Desktop Scale Polish & 33 Commits Pushed (`8e886f9`, 106 Total) (2027-01-02)**
  - **Universal Phone ABIs**: Updated `mobile/android/gradle.properties` to `reactNativeArchitectures=armeabi-v7a,arm64-v8a` (supports 100% of 64-bit & 32-bit Android phones, Android 7–17).
  - **Media3 Control Center & Lock Screen Perfection (`mobile/scripts/patch-expo-audio.mjs` + `postinstall`)**: Disabled `expo-audio` precompiled AAR to build patched `AudioControlsService.kt`, `MetadataInjectingPlayer.kt`, and `AudioPlaylist.kt` from source — empty `customLayout`/`mediaButtonPreferences` for standard `|<`/`||`/`>|` (preserving `ACTION_SKIP_TO_PREVIOUS`/`ACTION_SKIP_TO_NEXT` in `MediaSessionLegacyStub`), `C.WAKE_MODE_NETWORK`, `128 MB` local `SimpleCache`, `100ms`/`150ms` fast resume, rock-solid `||` during seek/skip, and exact `onPositionDiscontinuity`/`onMediaItemTransition` Lock Screen bar sync.
  - **0ms First-Play & Clean Auth UI**: Added `optimisticPlaying` in `mobile/src/context/player-context.tsx`, replaced fake Guest account on signed-out Profile with clean `Not signed in` + single `Continue with Google` CTA (hiding `Switch Account` / `Sign Out` until signed in), and removed redundant `Go to Profile` from all 5 sign-in sheets.
  - **Replaced Subscription/PRO with Ko-fi \$1 One-Time Donation (`Support Auravibe`)**: Renamed `subscription.routes.ts` → `donation.routes.ts`, `subscription.tsx` → `support.tsx` (rounded in-app Ko-fi bottom sheet), `Upgrade.tsx` → `Support.tsx`, `PremiumModal.tsx` → `SupportModal.tsx`; wired Ko-fi `$1` donation (`https://ko-fi.com/lyshandave`) across Mobile (in-app bottom sheet) & Desktop (clean new tab); uninstalled unused `@stripe/stripe-react-native`.
  - **Desktop Layout Polish**: Balanced `14.5px` root proportion on `1024px–1600px` laptops (`index.css`), sleek `64px` / `max-w-[680px]` dead-centered floating `MusicPlayer`, and compact `Support` card.
  - **Pushed & Built**: Pushed 33 logical commits to GitHub `origin/main` (`5173d95..8e886f9`, 106 total, strictly excluding `backend/.env` and `docker-compose.yml`), and built & published universal Release APK `v1.1.9` (`versionCode 11`, `51.55 MiB` / `54.05 MB`, `arm64-v8a` + `armeabi-v7a`, `HTTP 200` on LAN `http://192.168.100.6:8088/auravibe-mobile.apk`).

## Verification Status (2027-01-02)
- Backend `npx tsc --noEmit` & `npm run build`: PASS (exit 0)
- Frontend `npx tsc --noEmit` & `CI=true npm run build`: PASS (`Compiled successfully.`, 0 warnings)
- Mobile `npx tsc --noEmit` & `node scripts/patch-expo-audio.mjs`: PASS (`MOBILE_TSC=0`, `PATCH_EXIT=0`)
- Source JS/JSX & cleanup checks (`frontend/src`, `backend/src`, `mobile/src`): PASS (`JS_FILES=0`, `DEMO_HITS=0`, `OLD_SUB_FILES=0`)
- Standalone Universal Release APK (`v1.1.9`, `versionCode 11`, `arm64-v8a` + `armeabi-v7a`): PASS (`51.55 MiB` / `54.05 MB`, `HTTP 200` on LAN `:8088`)
- GitHub `origin/main`: PASS (`8e886f9`, 106 atomic commits pushed)
- Vercel Live Frontend (`https://auravibe-app.vercel.app`): PASS (`HTTP 200`)
- Railway Live Backend (`https://auravibe-production-3bb1.up.railway.app`): PASS (`5107e31b`, `50ms–85ms` warm streams, `24` active YT cookies)

## Pending / Next
- [ ] User verifies `v1.1.9` universal Release APK on phone (Control Center & Lock Screen sync, 0ms first play, Ko-fi `$1` bottom sheet, clean signed-out Profile)
- [ ] Push `v1.1.9` version bump (`mobile/app.json`, `mobile/android/app/build.gradle`) & `memory-bank/` updates when user asks

## Known Issues
| ID | Issue | Priority |
|----|-------|----------|
| — | None currently blocking | — |
<!-- MACHINE_BLOCK_END -->

<!-- USER_BLOCK_START -->
## Notes
<!-- User-editable section -->
<!-- USER_BLOCK_END -->
