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
  - **145 Atomic Commits Pushed to GitHub `main`** (`0e97f85`, including 39 latest commits `8e886f9..0e97f85`): True-black `#080808`/`#111111` mobile Dark Mode (`SLATE_HITS=0`), pure 1-tap Ko-fi bottom sheet (no header bar, opaque white canvas, snug height), zero `PRO` leftovers (`PRO_HITS=0`), redesigned docs-style Legal page (stationary sidebar, mobile 4-tab switcher, system browser links on mobile), Desktop Guest Playback + rock-steady Hi-Fi audio (`1.45x`, `MAX_LOUDNESS_TRIM = 1.0`, `4:1` soft-knee limiter), high-contrast Lyrics (`1.0` active vs `0.38`/`0.42` upcoming / `0.24` past) + `-0.22s` latency comp + `0ms` snap + GPU song-change rise + neighbor prefetch, LRC `[offset]` fix + `lyrics-cache.ts` CLI, IP-only `/geo/location` (`Philippines`), `top_artists_v14` 100% real Deezer counts, and `auth.routes.ts` 401 sanitization (`RAW_ERR=0`).
  - **Live Hosting Status**:
    - **Vercel Web (`https://auravibe-app.vercel.app`)**: Auto-deploys from `origin/main` (`0e97f85`).
    - **Railway Backend (`https://auravibe-production-3bb1.up.railway.app`)**: Live & verified **`HTTP 200`** (`7179373c`) — all latest backend fixes live (`top_artists_v14`, IP-only `/geo/location` → `Philippines`, LRC `[offset]` fix, `auth.routes.ts` 401 sanitization, plus verified 45-line *Patient Zero* LRC saved in live Railway PostgreSQL).
  - **Mobile App `v1.2.3` (`versionCode 15`, universal `arm64-v8a` + `armeabi-v7a`, `54.05 MB` Release APK — Live on LAN `:8088` at `scratch/apk-server/auravibe-mobile.apk`)**:
    - **True-Black Dark Mode (`#080808`/`#111111`/`#1a1a1a`)**: Unified across 100% of mobile modules, bottom nav, solid opaque `#141414` mini player (with opaque bottom `docked` shield on stack screens — zero track peek-through), Now Playing, Artist Profile, and Mix detail (`SLATE_HITS=0`).
    - **Pure 1-Tap Ko-fi Bottom Sheet (`mobile/src/components/kofi-donation-sheet.tsx`)**: Direct 1-tap clean white Ko-fi form matching Light Mode (no intermediate `support.tsx` card, no sheet header bar, `SOLID_BG_SCRIPT` preventing Android WebView bleed-through, snug dynamic height, tap outside/Back to close).
    - **Instant, High-Contrast, Smooth Lyrics**: Active `1.0` vs upcoming `0.38` vs past `0.24`, `0ms` instant white tap-to-seek highlight (`tappedLyricOverride` + `-effectiveSyncOffset` compensation + duration clamp), universal `-0.22s` `AUDIO_LATENCY_COMP` + safe `>= 3.5s` intro-bumper guard, `0ms` instant snap on tab/modal return, uninterrupted `420ms` GPU upward glide on song auto-next (`transitionAnimRef`), 2-tier RAM (150-entry) + sanitized `AsyncStorage` cache, in-flight dedup, and automatic `+1`/`+2`/`-1` neighbor lyrics prefetch.
    - **Native ExoPlayer `useAudioPlaylist` + Persistent Kotlin Patch (`mobile/scripts/patch-expo-audio.mjs`)**: Bright white Control Center & Lock Screen `|<`/`||`/`>|`, 100% synced Lock Screen seek bar, `C.WAKE_MODE_NETWORK`, `128 MB` `SimpleCache`, and `0ms` `optimisticPlaying`.
    - **System Browser Legal Links**: Privacy Policy & Terms in Mobile Settings open directly in the phone's default browser (`Linking.openURL`), pointing to the redesigned docs-style `Legal.tsx` page.
  - **Desktop Web Upgrades**:
    - **Guest Playback + Rock-Steady Hi-Fi Audio (`PlayerContext.tsx`)**: Guests can freely play, search, seek, queue, and view lyrics (matching Mobile) while Favorites, Follow, Playlists, and Library/Profile still require Sign In; locked `MAX_LOUDNESS_TRIM = 1.0`, `DIRECT_AUDIO_BOOST = 1.45`, and transparent `4:1` soft-knee `safetyLimiter` eliminating volume pumping.
    - **100% Real Data (`Philippines` + `top_artists_v14`)**: Omitted `X-Client-Timezone` on `/geo/location` (fixing PH `Singapore` mismatch); removed legacy `monthlyListeners / 45` injection so `Top Artists` and `Artist Profile` match 1:1 on live Deezer `nb_fan`, plus `0ms` `sessionStorage` SWR (`av_top_artists_v2`).
    - **Docs-Style Legal Page (`Legal.tsx`)**: Stationary left sidebar (`lg:h-screen lg:overflow-hidden`), clean mobile 4-tab switcher (no mobile TOC), non-clickable `<Logo />`, `/cookies` & `/dmca` routes, and minimal `© 2026 Auravibe. All rights reserved.` footer.
- **Next Steps**:
  - [ ] User verifies `v1.2.2` universal Release APK on phone (`http://192.168.100.6:8088/auravibe-mobile.apk`)
  - [ ] Deploy Railway live backend (`railway up`) only if/when user explicitly asks
- **Blockers**: None

## Decision Highlights (Still Binding)

> Only decisions that still bind current implementation. Full history & user preferences in `memory-bank/details/patterns.md`.

| Decision | Date | Direct Implementation Constraint |
|----------|------|----------------------------------|
| 100% TypeScript & Drizzle ORM | 2026-10 | Never introduce `.js`/`.jsx` in `frontend/src`, `backend/src`, or `mobile/src`; always use Drizzle ORM parameterized queries; never break web dual-engine playback (HTML5 + rock-steady 1.45x Web Audio soft-knee limiter + YouTube fallback). |
| Low-end / 1x DPI Monitor Readability | 2026-12-31 | Scope `-webkit-font-smoothing: antialiased` to HiDPI (`2x`/`192dpi`) only so 1x Windows displays keep crisp ClearType; use `font-weight: 500` base, `text-xs` minimum for labels/numbers, and `tabular-nums` for counters/timestamps. |
| Eye-Friendly Light Mode, True-Black Dark Mode & `::selection` | 2027-01-02 | Keep Light Mode on soft neutral slate (`#e7eaef` bg / `#f6f7fa` cards) and Mobile Dark Mode on pure true-black (`#080808` bg / `#111111` surface / `#1a1a1a` surfaceAlt / `#0e0e0e` nav — zero bluish-grey slate); use `color: inherit` with translucent rose `::selection` in Light Mode. |
| 100% Song Animated Now Playing BG | 2027-01-01 | Web (`colorExtractor.ts` + `MusicPlayer.tsx`) and Mobile (`now-playing-modal.tsx` `AnimatedNowPlayingBg`) must keep smooth 60fps GPU-composited motion visible even on monochrome/B&W covers while keeping lyrics/text razor-sharp. |
| Large-Monitor & Mobile Layout Balance | 2026-12-31 | Web `AppLayout.tsx` offsets `<main>` by `md:pl-[280px]` with centered `max-w-[1680px] mx-auto`; floating player centers over main content (`md:left-[280px]`); Now Playing art uses `w-[min(38vw,50vh,460px)] aspect-square`. |
| Backend Security & Error Sanitization | 2027-01-02 | All 500 & 401 responses must sanitize errors (zero raw `error.message` leaks, including `auth.routes.ts`); enforce rate limits on feedback/billing routes; validate URL schemes in `frontend/src/lib/api.ts` and keep `timeout: 25000`. |
| Mobile Expo SDK 58 & `expo-audio` | 2027-01-02 | Use `expo-audio` native **`useAudioPlaylist`** + `useAudioPlaylistStatus` (`loop: "all"`, `showNextTrack`/`showPreviousTrack`, `isLiveStream: false`, synchronous JSI `currentTime`) + `POST_NOTIFICATIONS` — never `expo-av`. Split `PlayerProgressContext` so 60fps progress updates never re-render tabs. |
| Lyrics Contrast, Sync, Caching & Zero UI Clutter | 2027-01-02 | Keep high-contrast active vs inactive lyrics (`1.0` active / `0.38`–`0.42` upcoming / `0.24` past), `-0.22s` `AUDIO_LATENCY_COMP`, safe `>= 3.5s` intro-bumper guard, `0ms` tab-return snap, GPU song-change rise, neighbor lyrics prefetch (`+1`/`+2`/`-1`), and official LRC `[offset]` subtraction in `lyrics.service.ts`. Never add extra sync buttons to UI; fix bad third-party LRC entries via `backend/src/scripts/lyrics-cache.ts`. |
| 100% Real Data, Guest Playback & Auth Mode | 2027-01-02 | Zero hardcoded/fake/fallback data anywhere (`top_artists_v14` exact live Deezer `nb_fan` matching Artist Profile 1:1, IP-only `/geo/location` without `X-Client-Timezone`, real followed artists, real-track Featured Banner). Desktop guests can freely play/search/seek/queue/view lyrics (Sign In required only for Favorites, Follow, Playlists, Library/Profile). Mobile uses native Google Sign-In + Firebase IDP exchange with zero demo tokens. |
| Instant Playback, Lock Screen, Legal & Ko-fi \$1 Sheet | 2027-01-02 | Backend `youtube.service.ts` uses Layer 3b InnerTube auto-resolve, 15m JioSaavn `402` breaker, and 12-track/4-parallel pre-warm (`~9ms` warm). Mobile keeps `mobile/scripts/patch-expo-audio.mjs` (`postinstall`) intact. Ko-fi `$1` donation (`https://ko-fi.com/lyshandave`, zero `PRO` leftovers): Mobile opens pure 1-tap white `KofiDonationSheet` (no header bar, `SOLID_BG_SCRIPT`, tap outside/Back to close); Desktop opens clean new tab. Privacy Policy & Terms open in mobile system browser (`Linking.openURL`) to the redesigned docs-style `Legal.tsx`. |
| Desktop Proportion, Hi-Fi Audio & Floating Player | 2027-01-02 | Use `html { font-size: 14.5px }` on `1024px–1600px` laptops, sleek `64px` / `max-w-[680px]` dead-centered floating `MusicPlayer`, and rock-steady Hi-Fi audio (`DIRECT_AUDIO_BOOST = 1.45`, `MAX_LOUDNESS_TRIM = 1.0`, gentle `4:1` soft-knee `safetyLimiter`) so volume never pumps. |
| Mobile UI, Tactile & Navigation Standards | 2027-01-02 | Official 7-bar waveform app icon with pure `#FFFFFF` Android Adaptive Icon (`mipmap-anydpi-v26/ic_launcher*.xml`); Star (`★`) for Favorites (never on track rows); 5-tab Library on both mobile & desktop; lightweight `Tap` (opacity only); zero-bounce seek bar + isolated `React.memo` scrubbers; calm 4-edge roaming Now Playing orb; zero white-flash Android navigation; GPU borderless bottom sheets; unified monochrome Profile/Settings icons with full-row tappable `ToggleSwitch`; launch Android Emulator silently (`CreateNoWindow = $true`). |
| Audit-First, Build-On-Command & Exact APK Path | 2027-01-02 | Always audit/double-check code line-by-line first and do **NOT** build APKs or push/deploy until user explicitly asks. Always copy built APKs to `scratch\apk-server\auravibe-mobile.apk` (the exact path `serve_apk.js` serves) and verify with `aapt2 dump badging`. |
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
