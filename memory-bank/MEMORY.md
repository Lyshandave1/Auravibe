# Project Memory

<!-- MACHINE_BLOCK_START -->
<!-- MEMORY_BANK_TEMPLATE:v7.1 -->

## Project Snapshot
- **Summary**: **Auravibe** — Full-stack TypeScript music streaming app (Node.js + Express + Drizzle ORM + PostgreSQL 16 backend; React 19 + TypeScript + TailwindCSS + Radix UI frontend; live frontend on Vercel).
- **Scope**: This file holds only high-signal context still affecting active work; full details live in `memory-bank/details/`.
- **Pointers**: Backend `backend/src/`, Frontend `frontend/src/`, Project rules `AGENTS.md`, Tech stack `memory-bank/details/tech.md`.

## Current Focus
> Updated: 2026-12-31

- **Active State**: Local full-system polish completed across all frontend & backend modules (readability, eye-friendly Light Mode, `::selection` fix, large-monitor & mobile layouts, 100% animated Now Playing backgrounds, OWASP A05 error sanitization & rate limiting). All changes are local and verified via `tsc --noEmit` (both backend & frontend) and backend `npm run build`.
- **Next Steps**:
  - [ ] User visual check on local dev / preview across Dark Mode, Light Mode, mobile, and large monitors
  - [ ] Deploy to production only upon explicit user request
- **Blockers**: None

## Decision Highlights (Still Binding)

> Only decisions that still bind current implementation. Full history & user preferences in `memory-bank/details/patterns.md`.

| Decision | Date | Direct Implementation Constraint |
|----------|------|----------------------------------|
| 100% TypeScript & Drizzle ORM | 2026-10 | Never introduce `.js`/`.jsx` in `frontend/src` or `backend/src`; always use Drizzle ORM parameterized queries; never break dual-engine playback (HTML5 +2.25x Web Audio limiter + YouTube fallback). |
| Low-end / 1x DPI Monitor Readability | 2026-12-31 | Scope `-webkit-font-smoothing: antialiased` to HiDPI (`2x`/`192dpi`) only so 1x Windows displays keep crisp ClearType; use `font-weight: 500` base, `text-xs` minimum for labels/numbers, and `tabular-nums` for counters/timestamps. |
| Eye-Friendly Light Mode & `::selection` | 2026-12-31 | Keep Light Mode on soft neutral slate (`#e7eaef` bg / `#f6f7fa` cards) instead of harsh `#ffffff`; use `color: inherit` with translucent rose `::selection` in Light Mode so copying text on dark banners never turns black-on-black. |
| 100% Song Animated Now Playing BG | 2026-12-31 | `colorExtractor.ts` caps luminance (`<= 0.62`), detects monochrome covers (`avgSat < 0.14`) to synthesize silver/slate/pearl orbs, and adds tonal spread for single-color covers; `MusicPlayer.tsx` uses GPU-composited `translate3d` orbs + dark depth cloud + dark scrim (no per-frame CSS blur). |
| Large-Monitor & Mobile Layout Balance | 2026-12-31 | `AppLayout.tsx` offsets `<main>` by `md:pl-[280px]` with centered `max-w-[1680px] mx-auto`; floating player centers over main content (`md:left-[280px]`); Now Playing album art uses `w-[min(38vw,50vh,460px)] aspect-square`. |
| Backend Security & Error Sanitization | 2026-12-31 | All 500 responses must use `sanitizeErrorDetail(error)` (zero raw `error.message` leaks); enforce rate limits on feedback/billing routes; validate URL schemes in `frontend/src/lib/api.ts` and keep `timeout: 25000`. |

## Routing Rules (Intent-Driven)

Pick 1–3 most relevant files based on what you need:

### General Intents

| Intent | Target File |
|--------|-------------|
| Tech stack, build/typecheck commands, environment | `memory-bank/details/tech.md` |
| User preferences, UI/UX standards, code conventions, decisions | `memory-bank/details/patterns.md` |
| Completed work, verification status, pending tasks | `memory-bank/details/progress.md` |
| Key bugs fixed & root-cause lessons (DPI, selection, monochrome bg) | `memory-bank/details/learnings/2026-12-31-readability-selection-and-monochrome-bg.md` |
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
