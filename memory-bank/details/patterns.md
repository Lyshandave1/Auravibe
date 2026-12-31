# Patterns, Decisions & User Preferences

<!-- MACHINE_BLOCK_START -->
## User Preferences
- **Language & Style**: Communicates in Tagalog/Taglish; prefers concise, direct, practical Taglish responses without fluff.
- **Full-System Thoroughness**: When asking for fixes or polish, expects **every module** across the entire system ("lahat ng modules walang pili") to be checked and updated consistently — never partial or cherry-picked fixes.
- **Readability First (Low-End Devices & Monitors)**: Text, labels, timestamps, and numbers must stay crisp, sharp, and readable even on low-end 1x DPI Windows monitors and budget mobile devices. Never blur text or use overly thin/tiny/dim typography.
- **Eye Comfort (Light & Dark Modes)**: UI must not be harsh on the eyes ("hindi masakit sa mata"). Light Mode must use a soft, glare-free neutral slate palette with strong text contrast; text selection (`::selection`) must remain clearly visible on both light cards and dark banners.
- **Responsive Across All Screens**: Layouts must stay balanced and well-proportioned on large/ultrawide monitors as well as mobile screens (no lopsided sidebars, no overlapping hero text/art, no clipped album covers on 768p laptops).
- **Smooth 60fps & 100% Animated Now Playing**: Every song (including black & white / monochrome and single-color covers) should have a smooth, visibly moving Now Playing liquid background powered by GPU-composited transforms (low-end friendly), while keeping lyrics, titles, and timestamps razor-sharp.
- **Inspect-First Discipline**: When the user asks to "check muna at wala ka muna baguhin", strictly perform read-only analysis first and wait for confirmation before editing any file.
- **Production Safety**: Never deploy to production without explicit user instruction.

## Technical Decisions
| Date | Decision | Reason |
|------|----------|--------|
| 2026-10 | 100% TypeScript + Drizzle ORM + PostgreSQL 16 | Strict type safety and parameterized queries across the full stack (`AGENTS.md`). |
| 2026-12-31 | Scope `-webkit-font-smoothing: antialiased` to HiDPI (`2x`/`192dpi`) + `font-weight: 500` base + `tabular-nums` | Preserves native Windows ClearType subpixel rendering on 1x DPI/low-end monitors and prevents blurry or jittery numbers. |
| 2026-12-31 | Soft slate Light Mode (`220 14% 92%` bg, `220 16% 97%` card) + `html.light ::selection { color: inherit; background: rgba(244, 63, 94, 0.32) }` | Eliminates white glare ("masakit sa mata") and fixes black-on-black invisible selected text on dark hero banners (e.g., Artist Profile). |
| 2026-12-31 | Move Google Fonts (`Manrope`, `Outfit`, `JetBrains Mono`) to `<link>` in `frontend/public/index.html` and drop unused `Inter` | Eliminates render-blocking CSS `@import` and reduces font payload. |
| 2026-12-31 | Monochrome & single-color orb synthesis in `colorExtractor.ts` + GPU `translate3d` orbs + dark depth cloud + dark scrim in `MusicPlayer.tsx` | Guarantees visible smooth motion for 100% of covers (including B&W covers like *About You*) at 60fps without per-frame CSS blur or washed-out lyrics. |
| 2026-12-31 | Centered `max-w-[1680px]` inner container in `AppLayout.tsx` + `md:left-[280px]` floating player + `w-[min(38vw,50vh,460px)]` Now Playing art | Keeps ultrawide/4K monitors, 768p laptops, and mobile viewports balanced and free of clipping/overlap. |
| 2026-12-31 | Full backend 500 sanitization (`sanitizeErrorDetail`) + rate limiters on feedback/billing + URL scheme guard & 25s timeout in `api.ts` | Closes OWASP A05 error leaks, protects abuse-prone endpoints, and prevents hanging client requests or unsafe URL schemes. |

## Code Conventions
- Keep all source files in `.ts` / `.tsx`; no `.js` / `.jsx` under `frontend/src` or `backend/src`.
- Prefer `text-xs` minimum + `tabular-nums` for metadata, counts, and timestamps instead of `10px–11px` dim `font-mono`.
- Always use `noopener noreferrer` on external links and `window.open` calls.
- Always pair dark scrims behind white text over album art or hero banners so text remains readable regardless of image brightness.
- Never break dual-engine audio playback in `PlayerContext.tsx` (HTML5 +2.25x Web Audio API limiter + YouTube fallback).
<!-- MACHINE_BLOCK_END -->

<!-- USER_BLOCK_START -->
## Additional Conventions
<!-- User-editable section -->
<!-- USER_BLOCK_END -->
