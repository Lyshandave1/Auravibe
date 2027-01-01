# Patterns, Decisions & User Preferences

<!-- MACHINE_BLOCK_START -->
## User Preferences
- **Language & Style**: Communicates in Tagalog/Taglish; prefers concise, direct, practical Taglish responses without fluff.
- **Full-System Thoroughness**: When asking for fixes or polish, expects **every module** across the entire system ("lahat ng modules walang pili") to be checked and updated consistently — never partial or cherry-picked fixes.
- **100% Real Data & Instant Performance (Mobile + Desktop)**: Zero hardcoded, fake, or fallback data anywhere in the app (real live Deezer `nb_fan` counts, real followed artists only, real-track Featured Banner). Both Mobile and Desktop screens must feel **100% instant** with zero loading spinners — pre-warm visible songs (`~9ms` warm playback), prefetch top artists/categories, use SWR caches (`RAM` + `AsyncStorage` / `sessionStorage`), and apply 0ms optimistic updates.
- **100% In-App Mobile Flows (No External Browser)**: Auth, Subscription Checkout, Billing Portal, Privacy Policy, and Terms of Service must stay inside the app (native `<InAppBrowserModal>` via `react-native-webview` for web pages; native Android account chooser for Google Sign-In when enabled). Never redirect out to Chrome or leave Chrome Custom Tabs stuck.
- **Final Mobile Auth Mode (Zero Demo Login)**: Strictly **no demo login tokens** (`testtoken_demo_123456`) in the mobile app. Use native in-app Google Sign-In (`@react-native-google-signin/google-signin`) with Firebase Auth REST `accounts:signInWithIdp` token exchange (`TurboModuleRegistry.get` guard kept for Expo Go safety).
- **Always-Visible Switch Account**: Never hide **Switch Account** in Profile `Account & Settings` — keep it visible whether the user is signed in or signed out.
- **Git Commit Granularity & External Browser Auth**: When pushing to GitHub, split genuine changes into granular logical/atomic commits (user targets high daily contribution levels, e.g., 45+ commits/day when pushing). When a CLI login or external web auth flow needs the user's existing browser session, open it directly in the user's system **Chrome** (`Start-Process chrome`), not the built-in browser.
- **Persistent Background Playback & Lock Screen Media Widget**: Music must keep playing when the phone is locked or screen is off, and the Lock Screen / Control Center media widget (cover art, title, artist, Prev / Play-Pause / Next, seek bar) must stay visible even while paused (`setActiveForLockScreen(true)`).
- **Tactile & Visual Smoothness**: Buttons, seek bar, and rows must feel lightweight, instant, and responsive ("hindi matigas/mabigat") — zero-bounce seek bar (`optimisticSeek` + `tapToSeek`), isolated `React.memo` scrubbers so controls never re-render every 200ms, clean opacity feedback (`Tap` / `TouchableOpacity`), never sinking scale or blurring/swelling rows. Android Back transitions must never flash white (`ThemeProvider` + `SystemUI`). Bottom sheets must be GPU-composited and borderless (no native white `Alert.alert`, no unnecessary `Cancel` footer).
- **Readability First (Low-End Devices & Monitors)**: Text, labels, timestamps, and numbers must stay crisp, sharp, and readable even on low-end 1x DPI Windows monitors and budget mobile devices. Never blur text or use overly thin/tiny/dim typography.
- **Eye Comfort (Light & Dark Modes)**: UI must not be harsh on the eyes ("hindi masakit sa mata"). Light Mode uses soft neutral slate (`#e7eaef` bg / `#f6f7fa` cards), Dark Mode uses `#0b0c10`; text selection (`::selection`) must stay readable on dark banners.
- **Responsive Across All Screens**: Layouts must stay balanced on ultrawide/large monitors, 768p laptops, and mobile screens.
- **Smooth 60fps & Calm 4-Edge Roaming Now Playing BG**: Every song (including B&W / monochrome and single-color covers) must have a visibly moving, smooth 60fps GPU-composited Now Playing background. On mobile, the `depthCloud` orb should be compact (`190×190`) and slowly glide & bounce gently off all 4 edges (top, bottom, left, right — not just up/down in the center) while keeping lyrics/titles/timestamps crisp white.
- **Brand & Mobile UI Standards**:
  - **Logo & App Icon**: Official Auravibe 7-bar waveform icon (`#FF3366 → #FF6584`) + wordmark. Android launcher icons must be **pure cardless transparent** (just the waveform icon itself, no dark square/box card behind it).
  - **Favorites Icon**: Star (`★`), NOT Heart — and do **not** put inline Star buttons on track rows (Artist Profile / Library); keep actions clean in the `⋯` sheet.
  - **Library Tabs (Both Mobile & Desktop)**: 5 tabs (`Recently Played`, `Favorites`, `Playlists`, `Albums`, `Artists`) — no redundant `Songs` tab. Empty states must be borderless and centered; Play/Shuffle pills compact and left-aligned.
  - **Mobile Bottom Nav**: Maya-style compact icon-only floating pill, matching app dark/light surface colors (no clashing colors or oversized active card), auto-hides on keyboard open, and waits ~180ms after keyboard close so it never floats upward with the keyboard.
  - **Mobile Home**: No user avatar in header; swipeable 18-song 3-row Quick Picks; `See all` links → `/section/[id]`; Made For You → `/mix/[id]`; real-track pre-warmed Featured Hero carousel.
  - **Mobile Search**: Desktop-matched circular Artists + borderless Songs; no filter icon; auto `Keyboard.dismiss()` when opening `⋯` sheet.
  - **Mobile Profile & Settings**: Clean Profile header + real live stats + 5-item `Account & Settings` list with **unified monochrome icons** (inline **Appearance** toggle, **Subscription**, 4-tab desktop-matched **Settings**, **Switch Account**, **Sign Out**). All toggle rows must be full-row tappable (not just the switch knob).
  - **Mobile Lyrics**: Consistent line wrapping (1-line sentences must stay 1-line when active — never jump to 2 lines), crisp readable white text (no blurry/washed-out past lines), smooth scroll, 100% accurate sync matching desktop on every song.
  - **Mobile Track Lists / Artist Profile**: Match desktop layout with curved cinematic hero in Dark & Light Mode, animated 3-bar `PlayingBars` replacing the track number when playing, 3-digit rank width (`width: 30`), and clearly visible `FOLLOW` / `FOLLOWING` pill.
  - **Dev Ergonomics**: Never pop up a visible CMD window when launching the Android Emulator.
- **Inspect-First Discipline**: When the user asks to "check muna at wala ka muna baguhin", strictly perform read-only analysis first and wait for confirmation before editing any file.
- **Production Safety**: Never deploy or push to GitHub/production without explicit user instruction.

## Technical Decisions
| Date | Decision | Reason |
|------|----------|--------|
| 2026-10 | 100% TypeScript + Drizzle ORM + PostgreSQL 16 | Strict type safety and parameterized queries across the full stack (`AGENTS.md`). |
| 2026-12-31 | Scope `-webkit-font-smoothing: antialiased` to HiDPI (`2x`/`192dpi`) + `font-weight: 500` base + `tabular-nums` | Preserves native Windows ClearType subpixel rendering on 1x DPI/low-end monitors and prevents blurry or jittery numbers. |
| 2026-12-31 | Soft slate Light Mode (`220 14% 92%` bg, `220 16% 97%` card) + `html.light ::selection { color: inherit; background: rgba(244, 63, 94, 0.32) }` | Eliminates white glare ("masakit sa mata") and fixes black-on-black invisible selected text on dark hero banners. |
| 2026-12-31 | Move Google Fonts (`Manrope`, `Outfit`, `JetBrains Mono`) to `<link>` in `frontend/public/index.html` and drop unused `Inter` | Eliminates render-blocking CSS `@import` and reduces font payload. |
| 2026-12-31 | Monochrome & single-color orb synthesis in `colorExtractor.ts` + GPU `translate3d` orbs + dark depth cloud + dark scrim in `MusicPlayer.tsx` | Guarantees visible smooth motion for 100% of covers (including B&W covers) at 60fps without per-frame CSS blur or washed-out lyrics. |
| 2026-12-31 | Centered `max-w-[1680px]` inner container in `AppLayout.tsx` + `md:left-[280px]` floating player + `w-[min(38vw,50vh,460px)]` Now Playing art | Keeps ultrawide/4K monitors, 768p laptops, and mobile viewports balanced and free of clipping/overlap. |
| 2026-12-31 | Full backend 500 sanitization (`sanitizeErrorDetail`) + rate limiters on feedback/billing + URL scheme guard & 25s timeout in `api.ts` | Closes OWASP A05 error leaks, protects abuse-prone endpoints, and prevents hanging client requests or unsafe URL schemes. |
| 2027-01-01 | Use `expo-audio` + split `PlayerProgressContext` + 2-tier RAM/AsyncStorage SWR cache in `mobile/` | `expo-av` was removed in Expo Go SDK 58; splitting progress context prevents 60fps tab re-renders; SWR cache delivers instant screen loads. |
| 2027-01-01 | Route Expo `__DEV__` API to local LAN `:5000` + increase backend NetEase `yrc-word-sync` `graceWait` (`900ms` → `2500ms`) | Eliminates mobile vs desktop lyric sync drift caused by Railway's US/EU IP timing out on 2-step NetEase requests and falling back to shifted LRCLIB timestamps. |
| 2027-01-01 | Identical `fontSize: 24, lineHeight: 32` for active & inactive mobile lyric lines + 60ms JSI `getPreciseTime()` + desktop `effectiveSyncOffset` formula | Prevents 1-line→2-line reflow jumps when a lyric becomes active and matches desktop sync accuracy across all songs. |
| 2027-01-01 | Native in-app Google Sign-In (`@react-native-google-signin/google-signin` + `expo-dev-client`) & Firebase Web Client ID verification in `auth.service.ts` | Keeps Sign In & Switch Account 100% inside the mobile app with zero browser redirect and removes all demo login tokens. |
| 2027-01-01 | Remove redundant `Songs` tab from both Mobile & Desktop Library + enforce real Deezer `nb_fan` & real followed artists only | Keeps navigation clean (5 tabs) and guarantees 100% real data with zero synthetic multipliers or fallback lists. |
| 2027-01-01 | `tap.tsx` opacity pressables, `toggle-switch.tsx` 60fps switch, `song-sheet-bus.ts` GPU borderless sheets, & `ThemeProvider` + `SystemUI` | Delivers crisp tactile response, zero Metro require cycles, and zero white flash on Android Back transitions. |
| 2027-01-01 | Backend Layer 3b InnerTube auto-resolve, 15m JioSaavn `402` breaker, 12-track/4-parallel pre-warm, & optional gitignored YouTube cookies | Fixes `404` + 12s hang on OPM/YouTube-exclusive tracks and drops warm audio playback to `7.9ms–9ms`. |
| 2027-01-01 | Mobile zero-bounce `optimisticSeek`, isolated `React.memo` scrubbers, `setActiveForLockScreen(true)` persistence, & `<InAppBrowserModal>` (`react-native-webview`) | Eliminates seek bounce and 200ms control re-renders, keeps Lock Screen / Control Center media widget active even while paused, and keeps Checkout/Portal/Policy/Terms 100% in-app. |
| 2027-01-01 | Desktop `frontend/src/lib/prewarm.ts` + SWR fixes (`PlaylistView`, `SectionView` `v18`, `Search`, `Library`, `Home`, `ArtistProfile`) | Brings mobile-grade instant song pre-warming, artist/category prefetching, and zero-spinner cached navigation to the Desktop web app. |
| 2027-01-02 | Firebase Auth REST `accounts:signInWithIdp` exchange in `mobile/src/context/auth-context.tsx` + always-visible `Switch Account` + Lock Screen `isLiveStream: false` & duration re-hydration + `CMAKE_OBJECT_PATH_MAX=220` | Makes native Android Google Sign-In work even against older/paused Railway deploys, keeps Switch Account accessible at all times, enables ExoPlayer Lock Screen scrubbing, and fixes Windows `RelWithDebInfo` Ninja 260-char path errors. |

## Code Conventions
- Keep all source files in `.ts` / `.tsx`; no `.js` / `.jsx` under `frontend/src`, `backend/src`, or `mobile/src`.
- Prefer `text-xs` minimum + `tabular-nums` for metadata, counts, and timestamps instead of `10px–11px` dim `font-mono`.
- Always use `noopener noreferrer` on external links and `window.open` calls.
- Always pair dark scrims behind white text over album art or hero banners so text remains readable regardless of image brightness.
- Never break web dual-engine audio playback in `PlayerContext.tsx` (HTML5 +2.25x Web Audio API limiter + YouTube fallback) or mobile `expo-audio` playback in `mobile/src/context/player-context.tsx`.
<!-- MACHINE_BLOCK_END -->

<!-- USER_BLOCK_START -->
## Additional Conventions
<!-- User-editable section -->
<!-- USER_BLOCK_END -->
