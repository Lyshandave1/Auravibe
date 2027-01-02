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
  - **All Latest Commits Shipped to GitHub `main` (`a7aa1df`)**: Includes Mobile `v1.2.6` Apple Music-inspired UI + Dusk Iris Violet accent + Karaoke/Sing Mode + Artist Profile completeness & dummy-track filter (`3e67077`), Railway `ffmpeg` in `backend/nixpacks.toml`, Backend artwork placeholder guard + Search speed (`450ms` budget) & 1:1 cover/portrait parity (`c8b02ec`, `7c816ba`, `search_v14`), Desktop Library strictly followed-only Artists + 0ms `sessionStorage` ArtistProfile cache (`7b5ef97`), and Desktop Sidebar `Get Android App` button + `README.md` release badge/links (`a7aa1df`).
  - **Live Hosting & Release Status**:
    - **Vercel Web (`https://auravibe-app.vercel.app`)**: Live & redeployed on `a7aa1df` (`HTTP 200`, 0ms cold-load Home prefetch, `Get Android App` sidebar CTA, followed-only Library Artists, 0ms ArtistProfile `sessionStorage` cache).
    - **Railway Backend (`https://auravibe-production-3bb1.up.railway.app`)**: Live & verified **`HTTP 200`** with `ffmpeg` installed via `nixpacks.toml`, `search_v14` (studio-album cover preference, homonym-band filter, `30ms` warm search, 1:1 Search ↔ Artist Profile cover/portrait parity), `artist_v12` image cache parity, `top_artists_v14` 100% real Deezer counts, IP-only `/geo/location` → `Philippines`, LRC `[offset]` fix, `auth.routes.ts` 401 sanitization, and verified *Patient Zero* LRC persisted in PostgreSQL.
    - **GitHub Releases (`v1.2.6` Latest)**: Published via `gh` CLI (`https://github.com/Lyshandave1/Auravibe/releases/tag/v1.2.6`) with `auravibe-mobile.apk` (`51.6 MB` / `54,077,924 bytes`, `versionCode 18`, universal `arm64-v8a` + `armeabi-v7a`) attached; permanent direct download URL: `https://github.com/Lyshandave1/Auravibe/releases/latest/download/auravibe-mobile.apk` (also served on local LAN `http://192.168.100.6:8088/auravibe-mobile.apk`).
  - **Mobile App `v1.2.6` (`versionCode 18`, universal `arm64-v8a` + `armeabi-v7a` — Shipped on GitHub Releases & LAN `:8088`)**:
    - **Flush-Bottom Curved Unified Dock (`(tabs)/_layout.tsx`, `mini-player.tsx`, `app/_layout.tsx`)**: Always-visible, fixed edge-to-edge unified dock (`left: -1, right: -1, bottom: -2`) with subtle curved top corners (`borderTopLeftRadius: 10`, `borderTopRightRadius: 10`), official `colors.navBg` (`#0e0e0e` Dark / `#f6f7fa` Light), matched `navigationBarColor`, compact lower nav icons (`NAV_ROW_HEIGHT = 48`, `Math.max(insets.bottom - 6, 9) + 2`), gesture-safe `<MiniPlayer docked />` (`Math.max(insets.bottom, 16) + 6`), zero gap between Mini-Player and Bottom Nav (`2.5px` progress bar divider), zero foggy scrim, and dynamic `paddingBottom` across all 10 screens.
    - **Refined Dusk Iris Violet Brand Accent + Minimal Capsule Tabs (`colors.ts`, `logo.tsx`, `library.tsx`, `search.tsx`, `artist/[name].tsx`)**: Switched mobile accent to velvety zero-AI **Dusk Iris Violet** (`#8467F2` Dark / `#6547D8` Light), upgraded Library & Search tabs to clean **Minimal Capsule Underline** tabs (`18×3px` active bar, zero loud pill boxes), removed redundant `+ Playlist` header button in Library, refined Artist `Following` pill to clean surface + violet `✓`, and unified all 7 track lists (Library, Search, Artist, Playlist, Mix, Section, Playing Next Queue) to borderless flat rows with zero track numbers, inset hairline dividers, and pure white `#ffffff` `PlayingBars` over `rgba(0,0,0,0.62)` cover scrim.
    - **Apple Music Playlist & Now Playing + Karaoke/Sing Mode (`playlist/[id].tsx`, `now-playing-modal.tsx`, `player-context.tsx`, `music.routes.ts`, `youtube.service.ts`)**: Centered Playlist hero cover + ambient glow + symmetric `[ ✎ ]  ( ▶ )  [ 🔀 ]` controls + endless auto-refilling `Add Songs` (stable keys, zero blink, smooth keyboard scroll); Apple Music Now Playing with minimal `v` / `⋯` (in-modal 60fps Song Action Sheet, zero exit), pure white scrubber/controls, virtualized `Playing Next` `FlatList`, floating `[ Lyrics ]  [ 🎤 ]  [ Queue ]` icons + borderless `0–100%` vocal slider, `250ms` RAM instrumental pre-warm (`?prewarm=1`), strict `resolveInstrumentalYoutubeVideo()` + loudness-matched `192k` FFmpeg M/S DSP, and 3-call single-slot ExoPlayer swap with `sawUnload` anti-race exact-timestamp resume.
    - **Dedicated `/support` Screen (`mobile/src/app/support.tsx`)**: Restored separate from 4-tab Settings (`Playback | Account | Privacy | Application`), showing the transparent `$1` Support Auravibe card (`♥ Donate $1` → clean white `KofiDonationSheet` with `SOLID_BG_SCRIPT` opaque canvas, no header bar, tap outside/Back to close).
    - **Quick Picks Polish (`mobile/src/app/(tabs)/index.tsx`)**: Razor-thin `StyleSheet.hairlineWidth` pink border only (`rgba(244, 63, 94, 0.78)`, zero pink fill) + stationary order via `quickPickOrderRef` (never teleports tapped track to slot #1; refreshes on Pull-to-Refresh).
    - **Instant, High-Contrast, Smooth Lyrics & Effortless Tabs (`now-playing-modal.tsx`, `tap.tsx`)**: Active `1.0` vs upcoming `0.38` vs past `0.24`, `0ms` instant white tap-to-seek highlight (`tappedLyricOverride` + `-effectiveSyncOffset` + duration clamp), uninterrupted `420ms` GPU song-end glide (`transitionAnimRef`), enlarged `44dp` `Player | Lyrics | Up Next` dock tabs (`activeOpacity={0.5}` + expanded `hitSlop`), `-0.22s` `AUDIO_LATENCY_COMP` + `>= 3.5s` intro guard, `0ms` tab-return snap, 2-tier RAM/AsyncStorage cache, and `+1`/`+2`/`-1` neighbor prefetch.
    - **True-Black Dark Mode & Native ExoPlayer**: Pure `#080808`/`#111111`/`#1a1a1a` Dark Mode (`SLATE_HITS=0`), native `useAudioPlaylist` + persistent `mobile/scripts/patch-expo-audio.mjs` (`128 MB` `SimpleCache`, `WAKE_MODE_NETWORK`, bright white Control Center/Lock Screen `|<`/`||`/`>|` & synced seek bar), and system browser Legal links (`Linking.openURL`).
    - **Artist Profile Completeness & Artwork Guard (`artist/[name].tsx`, `top-artists.tsx`, `lib/api.ts`)**: Defensive `DUMMY_TRACK_RE` + `isCleanTrack()` filter (blocks karaoke/ringtone/8D/slowed+reverb/nightcore/tribute/backing track/cover spam & `<30s` clips + dedup), 0ms `top_artists` RAM seed for instant hero portrait & fan count, horizontal **Albums & Singles** `ListFooterComponent` shelf, top-8 artist prefetch, and `PLACEHOLDER_IMG_RE` guard blocking Deezer empty placeholder MD5 + auto-upgrading `30x30/60x60/100x100bb` → `600x600bb`.
  - **Desktop Web Upgrades**:
    - **0ms Cold-Load Home + Guest Playback + Rock-Steady Hi-Fi Audio**: Pre-JS-bundle parallel boot fetch in `index.html` (`credentials: "omit"`), zero CORS `OPTIONS` preflight, persistent `localStorage` SWR (`Home.tsx`, `TopArtistsWidget.tsx`), guest playback/search/seek/queue/lyrics enabled, and rock-steady `1.45x` / `MAX_LOUDNESS_TRIM = 1.0` / `4:1` soft-knee limiter.
    - **Library Artists Parity, 0ms ArtistProfile Cache & Android App Download CTA**: `Library.tsx` shows strictly real `followedArtists` (1:1 parity with Mobile & `ArtistProfile` `FOLLOWING` state) + top-12 background prefetch; `lib/artists.ts` persists `av_artist_prof_v12_*` in `sessionStorage` for 0ms instant navigation even after refresh; `Sidebar.tsx` adds **`Get Android App`** button above *Support Auravibe* linking to GitHub `/releases/latest/download/auravibe-mobile.apk`.
    - **100% Real Data & Docs-Style Legal Page**: IP-only `/geo/location` (`Philippines`), `top_artists_v14` 1:1 live Deezer `nb_fan`, and stationary-sidebar `Legal.tsx` with mobile 4-tab switcher & minimal `© 2026 Auravibe. All rights reserved.` footer.
- **Next Steps**:
  - [ ] Keep local-only `backend/.env` and `docker-compose.yml` unstaged on future pushes
  - [ ] For future mobile releases, bump version/versionCode, build Release APK via Gradle, serve on LAN `:8088`, and publish a new GitHub Release tag with `auravibe-mobile.apk` attached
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
| Instant Playback, Lock Screen, Legal & Ko-fi \$1 Sheet | 2027-01-02 | Backend `youtube.service.ts` uses Layer 3b InnerTube auto-resolve, 15m JioSaavn `402` breaker, and 12-track/4-parallel pre-warm (`~9ms` warm); `seed.ts` preserves active `v9:%`, `artist_v10:%`+`artist_v12:%`, and `top_artists_v14:%` caches. Mobile keeps `mobile/scripts/patch-expo-audio.mjs` (`postinstall`) intact. Ko-fi `$1` donation (`https://ko-fi.com/lyshandave`, zero `PRO` leftovers): Mobile uses dedicated `/support` transparency screen (separate from 4-tab Settings) → clean white `KofiDonationSheet` (no header bar, `SOLID_BG_SCRIPT`, tap outside/Back to close); Desktop opens clean new tab. Privacy Policy & Terms open in mobile system browser (`Linking.openURL`) to the redesigned docs-style `Legal.tsx`. |
| Desktop Proportion, Hi-Fi Audio & Floating Player | 2027-01-02 | Use `html { font-size: 14.5px }` on `1024px–1600px` laptops, sleek `64px` / `max-w-[680px]` dead-centered floating `MusicPlayer`, and rock-steady Hi-Fi audio (`DIRECT_AUDIO_BOOST = 1.45`, `MAX_LOUDNESS_TRIM = 1.0`, gentle `4:1` soft-knee `safetyLimiter`) so volume never pumps. |
| Mobile UI, Tactile & Navigation Standards | 2027-01-02 | Refined zero-AI Dusk Iris Violet accent (`#8467F2` Dark / `#6547D8` Light); official 7-bar waveform app icon with pure `#FFFFFF` Android Adaptive Icon (`mipmap-anydpi-v26/ic_launcher*.xml`); Star (`★`) for Favorites (never on track rows); 5-tab Library on both mobile & desktop with Minimal Capsule Underline tabs (Library & Search, no redundant `+ Playlist` button); always-visible flush-bottom curved unified dock (`borderTopLeftRadius/RightRadius: 10`, `bottom: -2`, `colors.navBg`, matched `navigationBarColor`, gesture-safe `<MiniPlayer docked />`, dynamic `paddingBottom`, never auto-hides on scroll); unified borderless Apple Music track rows across all 7 lists (no track numbers, inset hairline dividers, pure white `#ffffff` `PlayingBars` over `0.62` cover scrim); Apple Music Playlist (`[ ✎ ] ( ▶ ) [ 🔀 ]` + endless auto-refilling recommendations) & Now Playing (in-modal `⋯` sheet, `[ Lyrics ] [ 🎤 ] [ Queue ]` + Karaoke Sing Mode); Quick Picks razor-thin `StyleSheet.hairlineWidth` violet border + stationary order; lightweight `Tap` (`activeOpacity = 0.58`); zero-bounce seek bar + isolated `React.memo` scrubbers; calm 4-edge roaming Now Playing orb; zero white-flash Android navigation; GPU borderless bottom sheets; unified monochrome Profile/Settings icons with full-row tappable `ToggleSwitch`; launch Android Emulator silently (`CreateNoWindow = $true`). |
| Audit-First, Build-On-Command & APK Distribution | 2027-01-02 | Always audit/double-check code line-by-line first and do **NOT** build APKs or push/deploy until user explicitly asks. Keep `backend/.env` and local `docker-compose.yml` unstaged. When building/releasing mobile APKs, copy `app-release.apk` to `auravibe-mobile.apk`, serve over LAN (`http://192.168.100.6:8088/auravibe-mobile.apk`), and publish a versioned GitHub Release (`gh release create vX.Y.Z`) with `auravibe-mobile.apk` attached so Desktop & README `/releases/latest/download/auravibe-mobile.apk` stay up to date. |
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
