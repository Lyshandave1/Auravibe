# Project Memory

<!-- MACHINE_BLOCK_START -->
<!-- MEMORY_BANK_TEMPLATE:v7.1 -->

## Project Snapshot
- **Summary**: **Auravibe** — Full-stack TypeScript music streaming platform: Node.js + Express + Drizzle ORM + PostgreSQL 16 backend (local `:5000` & Railway `auravibe-production-3bb1.up.railway.app`), React 19 + TypeScript web frontend (local `:3000` & Vercel `auravibe-app.vercel.app`), **Electron Windows Desktop `.exe`** (`desktop/`), and **React Native + Expo SDK 58** mobile app (`mobile/`).
- **Scope**: This file holds only high-signal context still affecting active work; full details live in `memory-bank/details/`.
- **Pointers**: Backend `backend/src/`, Web Frontend `frontend/src/`, Desktop `desktop/src/`, Mobile App `mobile/src/`, Project rules `AGENTS.md`, Tech stack `memory-bank/details/tech.md`.

## Current Focus
> Updated: 2027-01-03

- **Active State**:
  - **Shipped to GitHub `origin/main` (`aecdc9d`) & Live Releases (`v1.2.6`)**:
    - **Windows Desktop `.exe` App (`desktop/`, `5265f64`, `9ebd4ed`)**: 100% TypeScript Electron wrapper (`desktop/src/main.ts`, `desktop/src/preload.ts`) wrapping `https://auravibe-app.vercel.app` with 1-click NSIS installer (`auravibe-desktop.exe`, `87.2 MB`), single-instance lock, `#080808` dark window, and in-app Google OAuth popup support. Removed download buttons from Web `Sidebar.tsx` per user preference ("github muna dapat"); kept both `.exe` and `.apk` download badges/links in `README.md`.
    - **Permanent Lyrics Override (`v9:override:`) & 67-Song Railway Audit (`6c35a50`, `718f9a7`)**: Duration-independent `v9:override:<artist>|<title>[|tv]` checked before all duration-bucketed caches/providers in `lyrics.service.ts`; `lyrics-cache.ts` `set` writes `v9:override:` & purges stale buckets (`shift` shifts `endTime` + `words[]`); `lyrics.routes.ts` protects `v9:override:%` during cache-clear; `seed.ts` aligned to `search_v14:%`; mobile `player-context.tsx` adds 0ms `AsyncStorage` hit + once-per-session silent SWR revalidation. All 67 cached songs verified on live Railway (*Patient Zero* returns `source=override`, `45 lines`, `first=11.2s` across all durations).
    - **Spotify-Speed Mobile Images & 0ms Artist Hydration (`8f8c6da`, `aecdc9d`)**: Right-sized `resolveUrl(url, tier)` to `"card"` (`300x300bb.webp` ~`15 KB` / `45ms` on Apple `mzstatic.com`; `250x250` ~`8–10 KB` / `42ms` on Deezer `dzcdn.net`) and `"full"` (`600x600bb.webp` / `500x500`) for Now Playing & Heroes; polite visible-first prefetch (`350ms` yield + 6-image waves, `180ms` apart) in `image-prefetch.ts`; exact pixel `gridCardWidth` from `useWindowDimensions()` fixing Android Fabric `0×0` blank Album/Playlist tiles; `cachePolicy="memory-disk"` + `transition={0}` across all 12 mobile screens; 0ms Artist Hero hydration via `image` route param + eager 16-artist background hydration + `useDeferredValue(tab)`.
    - **Live Hosting & Releases**:
      - **Vercel Web (`https://auravibe-app.vercel.app`)**: Live on `aecdc9d` (`HTTP 200`, 0ms cold-load Home prefetch, followed-only Library Artists, 0ms ArtistProfile `sessionStorage` cache, no sidebar download buttons).
      - **Railway Backend (`https://auravibe-production-3bb1.up.railway.app`)**: Live (`HTTP 200`, `ffmpeg` installed, `search_v14`, `v9:override:` lyrics, `top_artists_v14`, IP-only `/geo/location` → `Philippines`).
      - **GitHub Releases (`v1.2.6` Latest)**: `https://github.com/Lyshandave1/Auravibe/releases/tag/v1.2.6` with BOTH `auravibe-desktop.exe` (`87.2 MB`) and `auravibe-mobile.apk` (`51.6 MB`, universal `arm64-v8a` + `armeabi-v7a`) attached; permanent `/releases/latest/download/...` links active (also LAN `http://192.168.100.6:8088/auravibe-mobile.apk`).
  - **Completed Locally (UNCOMMITTED — Awaiting User Go-Signal to Push & Build APK)**:
    - **Mobile Offline Mode (`expo-sqlite` + `expo-file-system`)**:
      - `mobile/src/lib/offline-db.ts`: SQLite `auravibe_offline.db` (WAL mode, static `import * as SQLite`), 0ms synchronous RAM mirror (`getOfflineAudioUriSync`, `getOfflineCoverUriSync`, `getOfflineLyricsSync`), boot file verification, and auto-purge of legacy 30s preview files (`duration >= 90 && size < duration * 6500`).
      - `mobile/src/context/offline-context.tsx`: Manual Download + Smart Auto-Cache (LRU 30 songs / 250 MB), full-length `/api/music/stream/cloudmaster` downloads (blocks 30s iTunes/Deezer previews, supports `/uploads/`, YouTube fallback, duration-vs-filesize guard), parallel 3-song `downloadPlaylist`, `removePlaylistDownloads`, race-free `pendingPromoteManualRef`, `clearDownloadingIndicator`, and zero mid-download React re-renders (`FileSystem.downloadAsync`).
      - Wired `<OfflineProvider>` in `_layout.tsx`, `file://` URI support in `api.ts`, 0ms local `file://` playback + `queueSig` offline flag + `tryFallbackStream` guard + 6s Smart Auto-Cache + SQLite lyrics in `player-context.tsx`, and offline cover fallback in `mini-player.tsx` & `now-playing-modal.tsx`.
    - **Mobile UI Polish (Verified Live in Android Emulator Expo Go)**:
      - **Library `Downloads` Tab (`library.tsx`)**: Apple Music-style `Downloads` tab (works offline/signed-out, zero `%`, zero MB text, zero spinners — outlined grey `↓` while saving, solid violet `↓` when saved), plus full-width 50/50 `Play` & `Shuffle` buttons (`flex: 1, height: 42, borderRadius: 12`).
      - **Playlist Detail (`playlist/[id].tsx`)**: Removed redundant Edit (`✎`) button → symmetric dead-center 3-button row `[ ↓ ]  ( ▶ )  [ 🔀 ]` with a sleek 60fps GPU rotating Dusk Iris violet orbital arc around `↓` while downloading, `✓` when all downloaded (tap to confirm remove), and per-song `↓` icons.
      - **Song Action Sheet (`song-action-sheet.tsx`)**: Added `Download for Offline` / `Downloading...` / `Remove Download` row, plus instant 0ms `✓ Playlist` (violet) vs `+ Playlist` toggle chips (stays open for immediate confirmation).
      - **Home Quick Picks (`index.tsx`)**: Converted 3-row swipeable Quick Picks to borderless flat rows with `46×46` rounded covers, inset hairline dividers, and violet active song title.
- **Next Steps**:
  - [ ] Wait for user's explicit go-signal before committing/pushing Offline Mode + UI polish to GitHub or building a new Gradle Release APK (note: `expo-sqlite` & `expo-file-system` are native modules, so a new Release APK build is required for standalone phone install)
  - [ ] Keep local-only `backend/.env` and `docker-compose.yml` unstaged on future pushes
  - [ ] On Windows `gh.cmd`, always use `--notes-file <path>` (never multiline `--notes "..."`) when creating/editing GitHub Releases
- **Blockers**: None

## Decision Highlights (Still Binding)

> Only decisions that still bind current implementation. Full history & user preferences in `memory-bank/details/patterns.md`.

| Decision | Date | Direct Implementation Constraint |
|----------|------|----------------------------------|
| 100% TypeScript & Drizzle ORM | 2026-10 | Never introduce `.js`/`.jsx` in `frontend/src`, `backend/src`, `desktop/src`, or `mobile/src`; always use Drizzle ORM parameterized queries; never break web dual-engine playback (HTML5 + rock-steady 1.45x Web Audio soft-knee limiter + YouTube fallback). |
| Low-end / 1x DPI Monitor Readability | 2026-12-31 | Scope `-webkit-font-smoothing: antialiased` to HiDPI (`2x`/`192dpi`) only so 1x Windows displays keep crisp ClearType; use `font-weight: 500` base, `text-xs` minimum for labels/numbers, and `tabular-nums` for counters/timestamps. |
| Eye-Friendly Light Mode, True-Black Dark Mode & `::selection` | 2027-01-02 | Keep Light Mode on soft neutral slate (`#e7eaef` bg / `#f6f7fa` cards) and Mobile Dark Mode on pure true-black (`#080808` bg / `#111111` surface / `#1a1a1a` surfaceAlt / `#0e0e0e` nav — zero bluish-grey slate); use `color: inherit` with translucent rose `::selection` in Light Mode. |
| 100% Song Animated Now Playing BG | 2027-01-01 | Web (`colorExtractor.ts` + `MusicPlayer.tsx`) and Mobile (`now-playing-modal.tsx` `AnimatedNowPlayingBg`) must keep smooth 60fps GPU-composited motion visible even on monochrome/B&W covers while keeping lyrics/text razor-sharp. |
| Large-Monitor & Mobile Layout Balance | 2026-12-31 | Web `AppLayout.tsx` offsets `<main>` by `md:pl-[280px]` with centered `max-w-[1680px] mx-auto`; floating player centers over main content (`md:left-[280px]`); Now Playing art uses `w-[min(38vw,50vh,460px)] aspect-square`. |
| Backend Security & Error Sanitization | 2027-01-02 | All 500 & 401 responses must sanitize errors (zero raw `error.message` leaks, including `auth.routes.ts`); enforce rate limits on feedback/billing routes; validate URL schemes in `frontend/src/lib/api.ts` and keep `timeout: 25000`. |
| Mobile Expo SDK 58 & `expo-audio` | 2027-01-02 | Use `expo-audio` native **`useAudioPlaylist`** + `useAudioPlaylistStatus` (`loop: "all"`, `showNextTrack`/`showPreviousTrack`, `isLiveStream: false`, synchronous JSI `currentTime`) + `POST_NOTIFICATIONS` — never `expo-av`. Split `PlayerProgressContext` so 60fps progress updates never re-render tabs. |
| Lyrics Contrast, Sync, Caching & Zero UI Clutter | 2027-01-02 | Keep high-contrast active vs inactive lyrics (`1.0` active / `0.38`–`0.42` upcoming / `0.24` past), `-0.22s` `AUDIO_LATENCY_COMP`, safe `>= 3.5s` intro-bumper guard, `0ms` tab-return snap, GPU song-change rise, neighbor lyrics prefetch (`+1`/`+2`/`-1`), and official LRC `[offset]` subtraction in `lyrics.service.ts`. Never add extra sync buttons to UI; fix bad third-party LRC entries via `backend/src/scripts/lyrics-cache.ts`. |
| 100% Real Data, Guest Playback & Auth Mode | 2027-01-02 | Zero hardcoded/fake/fallback data anywhere (`top_artists_v14` exact live Deezer `nb_fan` matching Artist Profile 1:1, IP-only `/geo/location` without `X-Client-Timezone`, real followed artists, real-track Featured Banner). Desktop guests can freely play/search/seek/queue/view lyrics (Sign In required only for Favorites, Follow, Playlists, Library/Profile). Mobile uses native Google Sign-In + Firebase IDP exchange with zero demo tokens. |
| Instant Playback, Lock Screen, Legal & Ko-fi \$1 Sheet | 2027-01-02 | Backend `youtube.service.ts` uses Layer 3b InnerTube auto-resolve, 15m JioSaavn `402` breaker, and 12-track/4-parallel pre-warm (`~9ms` warm); `seed.ts` preserves active `v9:%`, `artist_v10:%`+`artist_v12:%`, and `top_artists_v14:%` caches. Mobile keeps `mobile/scripts/patch-expo-audio.mjs` (`postinstall`) intact. Ko-fi `$1` donation (`https://ko-fi.com/lyshandave`, zero `PRO` leftovers): Mobile uses dedicated `/support` transparency screen (separate from 4-tab Settings) → clean white `KofiDonationSheet` (no header bar, `SOLID_BG_SCRIPT`, tap outside/Back to close); Desktop opens clean new tab. Privacy Policy & Terms open in mobile system browser (`Linking.openURL`) to the redesigned docs-style `Legal.tsx`. |
| Desktop Proportion, Hi-Fi Audio & Floating Player | 2027-01-02 | Use `html { font-size: 14.5px }` on `1024px–1600px` laptops, sleek `64px` / `max-w-[680px]` dead-centered floating `MusicPlayer`, and rock-steady Hi-Fi audio (`DIRECT_AUDIO_BOOST = 1.45`, `MAX_LOUDNESS_TRIM = 1.0`, gentle `4:1` soft-knee `safetyLimiter`) so volume never pumps. |
| Mobile UI, Tactile & Navigation Standards | 2027-01-03 | Refined zero-AI Dusk Iris Violet accent (`#8467F2` Dark / `#6547D8` Light); official 7-bar waveform app icon with pure `#FFFFFF` Android Adaptive Icon; Star (`★`) for Favorites (never on track rows); 6-tab Mobile Library (`Recently Played`, `Favorites`, `Downloads`, `Playlists`, `Albums`, `Artists`) with Minimal Capsule Underline tabs & full-width 50/50 `Play`/`Shuffle`; `Downloads` tab has zero `%`, zero MB text, zero spinners (outlined grey `↓` while saving, solid violet `↓` when saved); always-visible flush-bottom curved unified dock (`borderTopLeftRadius/RightRadius: 10`, `bottom: -2`, `colors.navBg`, matched `navigationBarColor`, never auto-hides on scroll); unified borderless flat track rows across all lists + Home Quick Picks (no cards, inset hairline dividers, pure white `#ffffff` `PlayingBars` over `0.62` cover scrim); symmetric dead-center 3-button Playlist controls `[ ↓ ] ( ▶ ) [ 🔀 ]` (no Edit button there, 60fps orbital violet download arc); instant `✓`/`+` playlist toggle chips in `SongActionSheet`; Spotify-speed `15 KB` Apple WebP & `8–10 KB` Deezer avatars + polite 6-image prefetch waves + exact-pixel `gridCardWidth`; keep download links on GitHub Releases only (no Web Sidebar buttons yet). |
| Mobile Offline Mode (`expo-sqlite` + `expo-file-system`) | 2027-01-03 | Use static `import * as SQLite from "expo-sqlite"` (`auravibe_offline.db`, WAL mode) + 0ms RAM mirror (`offline-db.ts`); ALWAYS stream full-length tracks from `/api/music/stream/cloudmaster` (or resolved YouTube `videoId`) and block 30s iTunes/Deezer previews (`itunes.apple.com`, `mzstatic.com`, `dzcdn.net`) + duration-vs-filesize guard (`< duration * 6500`); Smart Auto-Cache LRU cap 30 songs / 250 MB; use `FileSystem.downloadAsync` (zero mid-download React re-renders). |
| Permanent `v9:override:` Lyrics & Audit-First Workflow | 2027-01-03 | Store manual lyric fixes under duration-independent `v9:override:<artist>|<title>[|tv]` (checked first in `lyrics.service.ts` and protected from cache-clear); always audit/double-check code line-by-line first and **NEVER** commit, push, deploy, or build APKs until the user explicitly asks. Keep `backend/.env` and local `docker-compose.yml` unstaged. Use `--notes-file` on Windows `gh.cmd`. |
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
