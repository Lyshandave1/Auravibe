# Project Memory

<!-- MACHINE_BLOCK_START -->
<!-- MEMORY_BANK_TEMPLATE:v7.1 -->

## Project Snapshot
- **Summary**: **Auravibe** — Full-stack TypeScript music streaming platform: Node.js + Express + Drizzle ORM + PostgreSQL 16 backend (local `:5000` & Railway `auravibe-production-3bb1.up.railway.app`), React 19 + TypeScript web frontend (local `:3000` & Vercel `auravibe-app.vercel.app`), and **React Native + Expo SDK 58** mobile app (`mobile/`).
- **Scope**: This file holds only high-signal context still affecting active work; full details live in `memory-bank/details/`.
- **Pointers**: Backend `backend/src/`, Web Frontend `frontend/src/`, Mobile App `mobile/src/`, Project rules `AGENTS.md`, Tech stack `memory-bank/details/tech.md`.

## Current Focus
> Updated: 2027-01-02

- **Active State**:
  - **73 Atomic Commits Pushed to GitHub `main`** (`59d187a..5173d95`, including 16 latest commits `205f259..5173d95`): Full backend (`~9ms` instant audio engine, Layer 3b InnerTube auto-resolve, 15m JioSaavn `402` breaker, 12-track/4-parallel pre-warm, optional gitignored YouTube cookies, `502` error sanitization, `.railwayignore`), desktop web (`prewarm.ts` + SWR fixes + `PlaylistView.tsx` `CI=true` ESLint fix), mobile app `v1.1.4`, repo cleanup, and `memory-bank/` pushed cleanly.
  - **Live Hosting Status**:
    - **Vercel Web (`https://auravibe-app.vercel.app`)**: Live & verified **`HTTP 200`**.
    - **Railway Backend (`https://auravibe-production-3bb1.up.railway.app`)**: Live & verified **`HTTP 200`** (`5107e31b`), `YOUTUBE_COOKIES_B64` active (`24` parsed cookies + `SAPISID`), `50ms–85ms` warm streams (`jiosaavn-320` / `netease-gdstudio-320` / `cloudmaster-innertube-aac`), `15m` JioSaavn `402` breaker active, and `502` audio proxy sanitized.
  - **Mobile App `v1.1.8` (`versionCode 10`, universal `arm64-v8a` + `armeabi-v7a`, `51.55 MB` APK) + `v1.1.9` Code Ready**:
    - Native ExoPlayer **`useAudioPlaylist`** (`mobile/src/context/player-context.tsx`) + persistent Kotlin patch (`mobile/scripts/patch-expo-audio.mjs` + `postinstall`, disabling `expo-audio` precompiled AAR):
      - **Media3 `PlaybackState` bytecode fix**: Empty `customLayout`/`mediaButtonPreferences` for standard `|<`/`||`/`>|` so `MediaSessionLegacyStub` preserves `ACTION_SKIP_TO_PREVIOUS` (16L) & `ACTION_SKIP_TO_NEXT` (32L) → bright white, 100% enabled buttons in BOTH Transsion Control Center & Lock Screen.
      - **Zero-flash `||` & 100% synced Lock Screen seek bar**: `getPlaybackState()`/`isPlaying()` keep `STATE_READY` while `STATE_BUFFERING && playWhenReady`, `forceRefreshMetadata()` on `STATE_READY`/`onPositionDiscontinuity`/`onMediaItemTransition`, `getCurrentPosition()` returns `0L` while buffering new track, `C.WAKE_MODE_NETWORK`, `128 MB` local `SimpleCache`, `100ms`/`150ms` fast resume, and `0ms` in-app `optimisticPlaying`.
    - Clean signed-out Profile (`Not signed in` + single `Continue with Google` CTA) + single-action `Continue with Google` sign-in sheets.
    - **Ko-fi \$1 One-Time Donation (`Support Auravibe`)**: Replaced Subscription/PRO across Mobile (`mobile/src/app/support.tsx`, rounded in-app Ko-fi bottom sheet), Desktop (`Support.tsx`, `SupportModal.tsx`, `Settings.tsx`, `Sidebar.tsx`, `Legal.tsx`, direct Ko-fi new tab), and Backend (`donation.routes.ts`).
    - **Desktop Proportion & Centering Polish**: Balanced `html { font-size: 14.5px }` on `1024px–1600px` laptops, sleek `64px` / `max-w-[680px]` dead-centered floating `MusicPlayer`, and compact `Support` card.
  - **Repo Cleanup**: Removed unused `frontend/src/components/MobileNav.tsx`, `design_guidelines.json`, root `local.properties`, `mobile/.claude/`, `backend/dist/`, `.vercel/`, and unused `expo-web-browser` plugin. All three workspaces pass `npx tsc --noEmit` (`0` errors, `0` JS/JSX source files).
- **Next Steps**:
  - [ ] Build `v1.1.9` universal Release APK when user gives go-signal ("build")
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
| Mobile Expo SDK 58 & `expo-audio` | 2027-01-02 | Use `expo-audio` native **`useAudioPlaylist`** + `useAudioPlaylistStatus` (`loop: "all"`, `showNextTrack`/`showPreviousTrack`, `isLiveStream: false`, synchronous JSI `currentTime`) + `POST_NOTIFICATIONS` — never `expo-av`. Split `PlayerProgressContext` so 60fps progress updates never re-render tabs. |
| Mobile Dev API & Lyric Sync Parity | 2027-01-01 | In `__DEV__`, `mobile/src/lib/api.ts` routes to local `:5000` backend (same as desktop) and uses Railway in production; `backend/src/services/lyrics.service.ts` uses `2500ms` NetEase `yrc-word-sync` `graceWait`. Mobile lyrics use identical `fontSize: 24, lineHeight: 32` for active/inactive lines + desktop `effectiveSyncOffset` formula. |
| 100% Real Data & Auth Mode | 2027-01-02 | Zero hardcoded, fake, or fallback data anywhere (exact live Deezer `nb_fan`, real followed artists only, real-track Featured Banner). Strictly no demo login tokens in mobile app; native in-app Google Sign-In (`@react-native-google-signin/google-signin`) exchanges Google ID tokens via Firebase Auth REST `accounts:signInWithIdp` (`TurboModuleRegistry.get` guard kept for Expo Go safety), and `Switch Account` stays always visible in Profile `Account & Settings`. |
| Instant Playback, Lock Screen & In-App WebView | 2027-01-01 | Backend `youtube.service.ts` uses Layer 3b InnerTube auto-resolve, 15m JioSaavn `402` breaker, and 12-track/4-parallel pre-warm (`~9ms` warm). Both mobile (`prewarmTracks`) and desktop (`frontend/src/lib/prewarm.ts`) pre-warm visible songs & prefetch top artists/categories. Mobile keeps `setActiveForLockScreen(true)` active even while paused and opens Checkout/Portal/Policy/Terms inside `<InAppBrowserModal>` (`react-native-webview`) — never external browser. |
| Mobile UI, Tactile & Navigation Standards | 2027-01-02 | Official 7-bar waveform app icon with pure `#FFFFFF` Android Adaptive Icon (`mipmap-anydpi-v26/ic_launcher*.xml`, no maroon/dark card box on App Security Scan); Star (`★`) for Favorites (never on track rows); 5-tab Library on both mobile & desktop (no redundant `Songs` tab); lightweight `Tap` (opacity only, no sinking/swelling); zero-bounce seek bar + isolated `React.memo` scrubbers; calm 4-edge roaming Now Playing orb; zero white-flash Android navigation; GPU borderless bottom sheets; unified monochrome Profile/Settings icons with full-row tappable `ToggleSwitch`; launch Android Emulator silently (`CreateNoWindow = $true`). |
| Audit-First, Build-On-Command (APK) | 2027-01-02 | Always audit/double-check code line-by-line and confirm with the user first — do **NOT** build APKs proactively until the user explicitly gives the go-signal to build. |
| Windows Android Native Build CMake Fix | 2027-01-02 | Keep `arguments "-DCMAKE_OBJECT_PATH_MAX=220"` (`128`/`180` fail on `RNCSlider` in `RelWithDebInfo`) and `buildStagingDirectory file("C:/a/c")` in `mobile/android/app/build.gradle`; never pass `-Pandroid.*` flags on Gradle CLI (edit `gradle.properties` instead); keep user's `debug.keystore` synced to `mobile/android/app/debug.keystore`. |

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
