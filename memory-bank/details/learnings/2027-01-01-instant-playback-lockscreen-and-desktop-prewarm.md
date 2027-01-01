# Learning: ~9ms Instant Playback, Lock Screen Widget & Desktop Pre-Warming (2027-01-01)

## 1. Backend ~9ms Instant Audio Engine (`backend/src/services/youtube.service.ts`)
- **Root Cause of 12s Hang on OPM / YouTube-Exclusive Tracks**: `resolveDirectAudioStream("cloudmaster")` skipped Layer 2 (InnerTube) when `videoId === "cloudmaster"`, returning `404` on tracks missing from JioSaavn/NetEase/SoundCloud (e.g. *Rapstar — Flow-G*, *Gento — SB19*), causing the mobile fallback watchdog to stall for 12s.
- **Fixes**:
  - **Layer 3b**: Automatically resolves YouTube `videoId` via `resolveYoutubeVideos` and extracts direct AAC via `resolveViaVisionOsInnertube`, caching for 3h (`10800s`).
  - **15-min JioSaavn Circuit Breaker**: Trips on HTTP `402`/`403`/`429` (`saavnMirrorCircuitBrokenUntil`) to avoid repeating dead mirror waits.
  - **Expanded Pre-Warming**: `prewarmCloudMasterTracks` increased from `4` → `12` tracks, `MAX_BG_PREWARM_CONCURRENCY` `2` → `4`, with active-screen items prioritized at the front of the bounded 28-item queue.
  - **Optional Authenticated YouTube Cookies**: `loadYoutubeAuthCookies()` reads gitignored `backend/yt-cookies.txt` (or `YOUTUBE_COOKIES`/`YOUTUBE_COOKIES_B64` env vars) to attach `SAPISIDHASH` in InnerTube and `--cookies` in `yt-dlp`.
- **Result**: *Rapstar* dropped from `404` + 12s hang → `206` in **`9ms`** warm; *Gento* `206` in `0.89s` cold / **`7.9ms`** warm.

## 2. Mobile Zero-Bounce Seek, Lock Screen Media Widget & In-App WebView (`mobile/src/`)
- **Zero-Bounce Seek & 0-Rerender Controls**: Added `optimisticSeek` (`>= 220ms` & `< 0.75s` settle threshold), `<Slider tapToSeek />`, isolated `NowPlayingScrubber` & `MiniProgressBar` (`React.memo`), `350ms`-deferred `recordPlay`, and `4.5s` fallback watchdog.
- **Persistent Lock Screen / Control Center Widget**: Enabled `enableBackgroundPlayback: true` in `mobile/app.json`, `interruptionMode: "doNotMix"`, and `player.setActiveForLockScreen(true, metadata, { showSeekForward: true, showSeekBackward: true })` on play/track change — kept active while paused so Android/iOS media controls never disappear.
- **Calm 4-Edge Roaming Orb**: Resized `depthCloud` in `now-playing-modal.tsx` to `190×190` (`borderRadius: 95`) with independent `orbX` (`7.8s`, `-130 → +130`) and `orbY` (`5.9s`, `-230 → +230`) GPU sine loops.
- **100% In-App WebView**: Replaced `Linking.openURL` & stuck Chrome Custom Tabs with `<InAppBrowserModal>` (`react-native-webview`) for Stripe Checkout, Billing Portal, Privacy Policy, and Terms of Service.
- **Expo Go Guard**: Guarded `@react-native-google-signin/google-signin` with non-enforcing `TurboModuleRegistry.get("RNGoogleSignin")` so Expo Go never crashes while native Google Auth config remains ready for Dev Client / Release APK builds.

## 3. Desktop Web Instant Pre-Warm & SWR Fixes (`frontend/src/`)
- Created `frontend/src/lib/prewarm.ts` (`prewarmDesktopTracks`, 15-min TTL, max 200 entries).
- Wired song pre-warming and artist/category prefetching into `Home.tsx`, `Search.tsx`, `Library.tsx`, `PlaylistView.tsx`, `SectionView.tsx`, and `ArtistProfile.tsx`.
- Fixed `PlaylistView.tsx` SWR spinner flash (`if (!cached) setLoading(true)`), `SectionView.tsx` stale cache key (`av_home_feed_v17` → `av_home_feed_v18`), and `Library.tsx` `recentSongs` dedup (both ID and `title::artist`).

## 4. Android Build & Emulator Gotchas
- **Cardless Transparent Icons**: Removed adaptive icon box XMLs so Android launcher displays only the transparent Auravibe 7-bar waveform.
- **Debug Keystore Parity**: Sync `C:\Users\Dave\.android\debug.keystore` to `mobile/android/app/debug.keystore` so Firebase SHA-1 verification matches on APK builds.
- **Gradle CLI**: Never pass `-Pandroid.*` flags on Gradle CLI (causes Groovy `libraryVariants` error); edit `mobile/android/gradle.properties` instead.
- **Android 17 Emulator Black Screen**: Corrupted snapshots hang `VRI-Splash Screen`; cold-boot with `-no-snapshot-load` + `windowDisablePreview`.
