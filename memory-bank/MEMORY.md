# Project Memory

<!-- MACHINE_BLOCK_START -->
<!-- MEMORY_BANK_TEMPLATE:v7.1 -->

## Project Snapshot
- **Summary**: **Auravibe** — Full-stack TypeScript music streaming platform: Node.js + Express + Drizzle ORM + PostgreSQL 16 backend (local `:5000` & Railway `auravibe-production-3bb1.up.railway.app`), React 19 + TypeScript web frontend (local `:3000` & Vercel `auravibe-app.vercel.app`), and **React Native + Expo SDK 58** mobile app (`mobile/`).
- **Scope**: This file holds only high-signal context still affecting active work; full details live in `memory-bank/details/`.
- **Pointers**: Backend `backend/src/`, Web Frontend `frontend/src/`, Mobile App `mobile/src/`, Project rules `AGENTS.md`, Tech stack `memory-bank/details/tech.md`.

## Current Focus
> Updated: 2027-01-01

- **Active State**:
  - **Backend ~9ms Instant Audio Engine**: Added Layer 3b InnerTube auto-resolve for `"cloudmaster"` misses (fixes OPM / YouTube-exclusive tracks like *Rapstar* & *Gento* from `404`/12s hang → **`7.9ms–9ms`** warm), 15-min JioSaavn HTTP `402`/`403`/`429` circuit breaker, expanded pre-warming (`12` tracks, `4` parallel workers, active-screen priority queue), and optional gitignored YouTube auth cookie support (`backend/yt-cookies.txt` or env vars).
  - **Mobile App (`mobile/`) Instant & Lock Screen Overhaul**:
    - Zero-bounce seek bar (`optimisticSeek` + `<Slider tapToSeek />`), isolated `React.memo` scrubbers (`0` progress re-renders on controls), `350ms`-deferred `recordPlay`, `4.5s` fallback watchdog.
    - Persistent background playback + Lock Screen & Control Center media widget (`expo-audio` `setActiveForLockScreen(true, metadata, { showSeekForward: true, showSeekBackward: true })`, `interruptionMode: "doNotMix"`, `enableBackgroundPlayback: true` in `mobile/app.json`, stays active even while paused).
    - Now Playing calm 4-edge roaming orb (`190×190`, `orbX` `7.8s` / `orbY` `5.9s` GPU sine loops).
    - App-wide 15-min deduplicated `prewarmTracks` + artist/category prefetch across Home, Library (all 5 tabs + ID & `title::artist` dedup + status bar inset fix), Search, Artist Profile, Playlist, Mix, and Section.
    - 100% in-app `<InAppBrowserModal>` (`react-native-webview`) for Stripe Checkout, Billing Portal, Privacy Policy, and Terms of Service (replacing external browser & stuck Chrome Custom Tabs).
    - Pure cardless transparent Auravibe 7-bar waveform app icons (`mobile/assets/*` & `mipmap-*/ic_launcher*.png`); standalone `arm64-v8a` Release APK (`37.99 MB`, CMake `CMAKE_OBJECT_PATH_MAX=220`) served on LAN (`:8088`).
    - **Final Native In-App Google Sign-In**: Removed all Quick Demo Account flows (`DEMO_HITS=0`); wired `signInWithGoogle` with `GoogleSignin.getTokens()` fallback and clear user-facing error sheets (`TurboModuleRegistry.get` guard kept for Expo Go safety).
  - **Desktop Web (`frontend/src/`) Instant Pre-Warm & SWR Polish**: Added `frontend/src/lib/prewarm.ts` (`prewarmDesktopTracks`, 15-min TTL) and wired pre-warming + prefetching + SWR spinner fixes across `Home.tsx`, `Search.tsx`, `Library.tsx`, `PlaylistView.tsx` (fixed `CI=true` ESLint deps), `SectionView.tsx` (`av_home_feed_v18`), and `ArtistProfile.tsx`.
  - All three workspaces pass `npx tsc --noEmit` (`backend`, `frontend`, `mobile`), `backend` `npm run build` passes, and `frontend` `CI=true npm run build` passes with `0` warnings and `0` JS/JSX source files.
- **Next Steps**:
  - [ ] Verify Vercel & Railway auto-deployments after pushing to GitHub `main`
  - [ ] Add optional `YOUTUBE_COOKIES_B64` to Railway Variables for YouTube-exclusive/OPM reliability on cloud IP
  - [ ] Test native in-app Google Sign-In in the `37.99 MB` Release APK once Railway deploys `auth.service.ts`
- **Blockers**: None

## Decision Highlights (Still Binding)

> Only decisions that still bind current implementation. Full history & user preferences in `memory-bank/details/patterns.md`.

| Decision | Date | Direct Implementation Constraint |
|----------|------|----------------------------------|
| 100% TypeScript & Drizzle ORM | 2026-10 | Never introduce `.js`/`.jsx` in `frontend/src`, `backend/src`, or `mobile/src`; always use Drizzle ORM parameterized queries; never break web dual-engine playback (HTML5 +2.25x Web Audio limiter + YouTube fallback). |
| Low-end / 1x DPI Monitor Readability | 2026-12-31 | Scope `-webkit-font-smoothing: antialiased` to HiDPI (`2x`/`192dpi`) only so 1x Windows displays keep crisp ClearType; use `font-weight: 500` base, `text-xs` minimum for labels/numbers, and `tabular-nums` for counters/timestamps. |
| Eye-Friendly Light Mode & `::selection` | 2026-12-31 | Keep Light Mode on soft neutral slate (`#e7eaef` bg / `#f6f7fa` cards) instead of harsh `#ffffff`; use `color: inherit` with translucent rose `::selection` in Light Mode so copying text on dark banners never turns black-on-black. |
| 100% Song Animated Now Playing BG | 2027-01-01 | Web (`colorExtractor.ts` + `MusicPlayer.tsx`) and Mobile (`now-playing-modal.tsx` `AnimatedNowPlayingBg`) must keep smooth 60fps GPU-composited motion visible even on monochrome/B&W covers while keeping lyrics/text razor-sharp. |
| Large-Monitor & Mobile Layout Balance | 2026-12-31 | Web `AppLayout.tsx` offsets `<main>` by `md:pl-[280px]` with centered `max-w-[1680px] mx-auto`; floating player centers over main content (`md:left-[280px]`); Now Playing art uses `w-[min(38vw,50vh,460px)] aspect-square`. |
| Backend Security & Error Sanitization | 2026-12-31 | All 500 responses must use `sanitizeErrorDetail(error)` (zero raw `error.message` leaks); enforce rate limits on feedback/billing routes; validate URL schemes in `frontend/src/lib/api.ts` and keep `timeout: 25000`. |
| Mobile Expo SDK 58 & `expo-audio` | 2027-01-01 | Use `expo-audio` (`useAudioPlayer`, `useAudioPlayerStatus`, synchronous JSI `player.currentTime`) — never `expo-av`. Split `PlayerProgressContext` so 60fps progress updates never re-render tabs. |
| Mobile Dev API & Lyric Sync Parity | 2027-01-01 | In `__DEV__`, `mobile/src/lib/api.ts` routes to local `:5000` backend (same as desktop) and uses Railway in production; `backend/src/services/lyrics.service.ts` uses `2500ms` NetEase `yrc-word-sync` `graceWait`. Mobile lyrics use identical `fontSize: 24, lineHeight: 32` for active/inactive lines + desktop `effectiveSyncOffset` formula. |
| 100% Real Data & Auth Mode | 2027-01-01 | Zero hardcoded, fake, or fallback data anywhere (exact live Deezer `nb_fan`, real followed artists only, real-track Featured Banner). Native in-app Google Sign-In (`@react-native-google-signin/google-signin` + Firebase Web Client ID) is configured and preserved, currently paused behind a `TurboModuleRegistry.get` guard with 1 Quick Demo Account button while developing in Expo Go. |
| Instant Playback, Lock Screen & In-App WebView | 2027-01-01 | Backend `youtube.service.ts` uses Layer 3b InnerTube auto-resolve, 15m JioSaavn `402` breaker, and 12-track/4-parallel pre-warm (`~9ms` warm). Both mobile (`prewarmTracks`) and desktop (`frontend/src/lib/prewarm.ts`) pre-warm visible songs & prefetch top artists/categories. Mobile keeps `setActiveForLockScreen(true)` active even while paused and opens Checkout/Portal/Policy/Terms inside `<InAppBrowserModal>` (`react-native-webview`) — never external browser. |
| Mobile UI, Tactile & Navigation Standards | 2027-01-01 | Official cardless transparent 7-bar waveform app icon (no dark box/card); Star (`★`) for Favorites (never on track rows); 5-tab Library on both mobile & desktop (no redundant `Songs` tab); lightweight `Tap` (opacity only, no sinking/swelling); zero-bounce seek bar + isolated `React.memo` scrubbers; calm 4-edge roaming Now Playing orb; zero white-flash Android navigation; GPU borderless bottom sheets; unified monochrome Profile/Settings icons with full-row tappable `ToggleSwitch`; launch Android Emulator silently (`CreateNoWindow = $true`). |
| Windows Android Native Build CMake Fix | 2027-01-01 | Keep `arguments "-DCMAKE_OBJECT_PATH_MAX=180"` (min valid 128) and `buildStagingDirectory file("C:/a/c")` in `mobile/android/app/build.gradle`; never pass `-Pandroid.*` flags on Gradle CLI (edit `gradle.properties` instead); keep user's `debug.keystore` synced to `mobile/android/app/debug.keystore`. |

## Routing Rules (Intent-Driven)

Pick 1–3 most relevant files based on what you need:

### General Intents

| Intent | Target File |
|--------|-------------|
| Tech stack, build/typecheck commands, Expo Go / Dev Client & Android setup | `memory-bank/details/tech.md` |
| User preferences, UI/UX standards (web + mobile), code conventions, decisions | `memory-bank/details/patterns.md` |
| Completed work, verification status, pending tasks | `memory-bank/details/progress.md` |
| Web DPI readability, `::selection` fix, monochrome Now Playing bg | `memory-bank/details/learnings/2026-12-31-readability-selection-and-monochrome-bg.md` |
| Mobile Expo SDK 58 `expo-audio`, SWR cache, & NetEase `yrc-word-sync` lyric sync fix | `memory-bank/details/learnings/2027-01-01-mobile-expo58-audio-and-lyric-sync.md` |
| Mobile Native Google Sign-In, Windows CMake 260-char fix, & smooth UI architecture | `memory-bank/details/learnings/2027-01-01-mobile-native-google-signin-and-windows-cmake.md` |
| ~9ms instant playback, Lock Screen media widget, & Desktop pre-warming/SWR fixes | `memory-bank/details/learnings/2027-01-01-instant-playback-lockscreen-and-desktop-prewarm.md` |
| Unsure of filename | Glob `memory-bank/details/**/*.md` first |

## Drill-Down Protocol

1. **Start from `MEMORY.md`** for actionable constraints; drill down into `details/` only when needed.
2. **Direct-read 1–3 `details/` files** by default and stop once enough context is loaded.
3. **Anti-hallucination**: Treat anything not recorded here or verified in code as unknown.
4. **Cite file paths** when referencing project memory.

## Write Safety Rules

- Only write `.md` files inside `memory-bank/`.
- Never store API keys, passwords, bearer tokens, private user emails/data, or credentials.

## Top Quick Answers

1. Q: What language and tone does the user prefer?
   A: Concise, direct Taglish (Tagalog/English) matching the user's style → `memory-bank/details/patterns.md`
2. Q: Why did text look blurry on low-end/Windows monitors or black when copied in Light Mode?
   A: 1x DPI antialiased smoothing + `html.light ::selection { color: #000 }` on dark banners → `memory-bank/details/learnings/2026-12-31-readability-selection-and-monochrome-bg.md`
3. Q: How do we ensure every song (including B&W covers) has a moving Now Playing background without blurring text?
   A: Monochrome/single-color orb synthesis in `colorExtractor.ts` + GPU `translate3d` orbs & adaptive dark scrim in `MusicPlayer.tsx` → `memory-bank/details/progress.md`

<!-- MACHINE_BLOCK_END -->

<!-- USER_BLOCK_START -->
## User Notes
<!-- Add personal notes here; AI will not overwrite this block. -->
<!-- USER_BLOCK_END -->
