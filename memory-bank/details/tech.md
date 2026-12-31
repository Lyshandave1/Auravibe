# Tech Stack & Commands

<!-- MACHINE_BLOCK_START -->
## Tech Stack
| Layer | Technology |
|-------|------------|
| Language | 100% TypeScript (`.ts` and `.tsx` only in `frontend/src` and `backend/src`) |
| Backend | Node.js + Express + Drizzle ORM + PostgreSQL 16 |
| Frontend | React 19 + TypeScript + TailwindCSS + Radix UI + React Context API (`craco`) |
| Audio Playback | Dual-engine: HTML5 Audio (+2.25x Web Audio API limiter gain stage) + YouTube IFrame fallback |
| State Contexts | `AuthContext`, `PlayerContext`, `DataContext`, `UIContext`, `LanguageContext` (`en`, `fil`, `es`, `fr`) |
| Database GUI | pgAdmin 4 (`http://localhost:5050`) |
| Hosting | Frontend deployed on Vercel (`auravibe-app.vercel.app`) — deploy only on explicit user request |

## Common Commands
```powershell
# Start full local dev environment (root)
npm run dev

# Backend typecheck & build
cd backend; npx tsc --noEmit
cd backend; npm run build

# Frontend typecheck & production build
cd frontend; npx tsc --noEmit
cd frontend; npm run build
```

## Environment Notes
- OS: Windows (PowerShell 5.1; use `;` instead of `&&` when chaining commands).
- Note: `craco build` in Windows PowerShell can keep the wrapper shell open after printing `Compiled successfully.`; check build output rather than assuming a hang.
- Never downgrade from PostgreSQL, reintroduce MongoDB, or add raw SQL string concatenation.
<!-- MACHINE_BLOCK_END -->

<!-- USER_BLOCK_START -->
## Additional Notes
<!-- User-editable section -->
<!-- USER_BLOCK_END -->
