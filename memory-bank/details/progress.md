# Progress

<!-- MACHINE_BLOCK_START -->
## Completed
- [x] **Typography, Low-End Monitor Readability & Font Loading** (`frontend/public/index.html`, `frontend/src/index.css`)
  - Moved Google Fonts (`Manrope`, `Outfit`, `JetBrains Mono`) from render-blocking CSS `@import` to `<link>`; removed unused `Inter`.
  - Scoped `-webkit-font-smoothing: antialiased` to HiDPI (`2x`/`192dpi`) so 1x Windows/low-end monitors keep crisp ClearType; set `body { font-weight: 500; text-rendering: optimizeLegibility; }`.
  - Upgraded muted text contrast in Dark Mode (`--muted-foreground: 240 6% 74%`).
- [x] **Eye-Friendly Light Mode & `::selection` Bug Fix** (`frontend/public/index.html`, `frontend/src/index.css`)
  - Redesigned `.light` to glare-free soft neutral slate (`--background: 220 14% 92%`, `--card: 220 16% 97%`, `--border: 220 10% 78%`, `--foreground: 222 22% 11%`, `--muted-foreground: 220 12% 28%`) and synced pre-paint `html.light` background (`#e7eaef` / `#161a22`).
  - Fixed `::selection`: dark mode uses `rgba(255, 77, 112, 0.38)` / `#ffffff`; light mode uses `rgba(244, 63, 94, 0.32)` / `color: inherit` so copying text on dark banners (e.g. Artist Profile) never turns black-on-black.
- [x] **Large-Monitor, Laptop & Mobile Layout Polish Across All Modules**
  - `frontend/src/components/AppLayout.tsx`: `w-full md:pl-[280px]` with centered inner `max-w-[1680px] mx-auto px-4 md:px-8 lg:px-10`, safe-top padding, and floating player clearance.
  - `frontend/src/components/MusicPlayer.tsx`: Centered floating bar on desktop (`md:left-[280px]`), mobile mini-player bottom progress bar, `text-xs font-semibold tabular-nums` timestamps, responsive album art (`w-[min(38vw,50vh,460px)] aspect-square`).
  - `frontend/src/pages/Home.tsx`: `2xl:grid-cols-[minmax(0,1fr)_356px]`, stronger hero/category scrims, right-padding guard (`md:pr-56 lg:pr-72`) + `line-clamp-3` to prevent title/art collisions.
  - Polished all remaining modules (`HeaderSearch`, `Sidebar`, `SongRow`, `AccountMenu`, `Logo`, `QueuePanel`, `MobileNav`, `MixCard`, `TopArtistsWidget`, `GenresWidget`, `Search`, `ArtistProfile`, `Profile`, `Settings`, `SectionView`, `Upgrade`, `Library`, `PlaylistView`, `Login`, `SignInDialog`): crisp `text-xs` + `tabular-nums`, stronger scrims, mobile `flex-wrap`, and `noopener noreferrer` on external links.
- [x] **100% Song Animated Now Playing Background (Sharp Text Guarantee)** (`frontend/src/lib/colorExtractor.ts`, `frontend/src/components/MusicPlayer.tsx`, `frontend/src/index.css`)
  - Luminance cap (`<= 0.62`), automatic monochrome/B&W cover detection (`avgSat < 0.14` → silver-mist/deep-slate/pearl-gray orbs), and tonal-spread synthesis for single-color covers.
  - Single static blurred cover + 3 GPU-composited `translate3d` orbs + counter-drifting dark depth cloud + adaptive dark readability scrim; widened `@keyframes warm-liquid-float-1/2/3` drift (`±18%–24%`).
  - Upgraded `.am-lyric-line` and `.am-lyric-line-active` with crisp contrast and dark/glow `text-shadow`.
- [x] **Backend Security, Rate Limiting & API Resilience**
  - `backend/src/routes/auth.routes.ts`, `user.routes.ts` (24 endpoints), `music.routes.ts` (6 endpoints), `lyrics.routes.ts` (3 endpoints), `subscription.routes.ts`: Replaced all raw `error.message` 500 leaks with `sanitizeErrorDetail(error)` (verified zero leaks remaining).
  - `backend/src/routes/feedback.routes.ts`: Added `feedbackRateLimiter` (15 req / 15 min) and 50-char `category` cap.
  - `backend/src/routes/subscription.routes.ts`: Added `billingRateLimiter` (30 req / 15 min).
  - `backend/src/routes/lyrics.routes.ts`: Capped `/api/translate` text to 500 chars, sanitized lang codes, capped `singlePhraseCache` at 1000 entries.
  - `frontend/src/lib/api.ts`: Added `timeout: 25000` and strict URL scheme validation in `resolveUrl`.

## Verification Status (2026-12-31)
- Backend `npx tsc --noEmit`: PASS (exit 0)
- Backend `npm run build`: PASS (exit 0)
- Backend security grep: PASS (zero raw 500 error leaks)
- Frontend `npx tsc --noEmit`: PASS (exit 0, run after final edits)
- Frontend `npm run build` (`craco build`): Compiled successfully (`291.02 kB` gzip JS, `17.04 kB` gzip CSS) prior to final two minor CSS/TSX passes (both verified with `tsc --noEmit`).

## Pending / Next
- [ ] Run final `frontend` production build check if preparing a release
- [ ] Visual spot-check on local dev / preview by user
- [ ] Deploy to production only when user explicitly asks

## Known Issues
| ID | Issue | Priority |
|----|-------|----------|
| — | None currently blocking | — |
<!-- MACHINE_BLOCK_END -->

<!-- USER_BLOCK_START -->
## Notes
<!-- User-editable section -->
<!-- USER_BLOCK_END -->
