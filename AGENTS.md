# Music Agent Instructions

This document helps AI coding agents be immediately productive in the **Music** application (Full-Stack TypeScript: Node.js + Express + Drizzle ORM + PostgreSQL 16 backend, and React 19 + TypeScript frontend).

**Last Updated**: October 2026  
**Status**: Production-ready with active development  
**Architecture**: 100% TypeScript (`.ts` and `.tsx` only — no `.js` or `.jsx` source files)

---

## Quick Start

### Local Setup
```bash
# Automated Start (Root 1-Command)
npm run dev

# Or Individual Services:
# Docker: docker compose up -d
# Backend: cd backend && npm run dev
# Frontend: cd frontend && npm start
```

### Environment
- **Backend**: Node.js + Express + TypeScript, Drizzle ORM + PostgreSQL 16
- **Database GUI**: pgAdmin 4 running on `http://localhost:5050`
- **Frontend**: React 19 + TypeScript, TailwindCSS + Radix UI primitives, Context API
- **Auth**: Bearer tokens (`localStorage.av_token`) or session cookies
- **Test User**: `user_testdemo001` / Bearer token `testtoken_demo_123456`

---

## AI Agent Capabilities & Scope

### ✅ AI Agents Should
- Modify code in `backend/src/` (Express routes, services, Drizzle schemas) and `frontend/src/` (React TypeScript components)
- Add new features: endpoints, context providers, UI components, API integrations
- Maintain 100% TypeScript across all source files (`.ts` and `.tsx`)
- Ensure all database queries utilize Drizzle ORM with strict type safety
- Write tests or verification scripts using `tsx` or Jest
- Use existing patterns: async/await, React Context API, Radix UI primitives

### ⚠️ AI Agents Should NOT
- Introduce any `.js` or `.jsx` files in `frontend/src` or `backend/src`
- Downgrade from PostgreSQL or use raw string concatenation in SQL queries (always use Drizzle ORM parameterization)
- Reintroduce MongoDB or Emergent-specific packages
- Deploy to production without explicit user request
- Break audio playback (HTML5 with +2.25x Web Audio API limiter gain stage + YouTube fallback)

---

## Architecture

### Backend (Node.js + Express + TypeScript + Drizzle ORM)
**Root**: `backend/src/`

**Key Endpoints**:
| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/api/auth/*` | POST/GET | User auth, login, logout, me |
| `/api/content/feed` | GET | Genre-based home feed |
| `/api/content/genres` | GET | List available genres |
| `/api/content/categories` | GET | List category chips |
| `/api/content/featured-slides` | GET | Hero banner slides |
| `/api/music/search` | GET | Search songs/artists/albums from iTunes |
| `/api/music/youtube` | GET | Resolve YouTube video IDs for songs |
| `/api/lyrics` | GET | Fetch synced/plain lyrics from lrclib.net with PostgreSQL caching |
| `/api/favorites/*` | GET/POST/DELETE | Favorite songs management |
| `/api/playlists/*` | GET/POST/PUT/DELETE | Playlist & playlist songs CRUD |
| `/api/history` | GET/POST | Play history tracking |
| `/api/uploads` | POST/GET | User audio uploads |
| `/api/settings` | GET/PUT | User preferences (autoplay, theme, etc.) |

### Frontend (React 19 + TypeScript)
**Root**: `frontend/src/`

**State Management**:
1. **AuthContext** (`context/AuthContext.tsx`):
   - `user`, `loading`, `checkAuth()`, `logout()`
2. **PlayerContext** (`context/PlayerContext.tsx`):
   - `queue[]`, `currentIndex`, `isPlaying`, `progress`, `volume`
   - Dual engines: HTML5 Audio with Web Audio API limiter (+2.25x gain stage) + YouTube IFrame fallback
3. **DataContext** (`context/DataContext.tsx`):
   - `favorites` (Set), `playlists`, `history`, `uploads`, `settings`
4. **UIContext** (`context/UIContext.tsx`):
   - Modal visibility flags: `createPlaylistOpen`, `addToPlaylistOpen`, `uploadOpen`, `renamePlaylistOpen`
5. **LanguageContext** (`context/LanguageContext.tsx`):
   - Multi-language support (`en`, `fil`, `es`, `fr`)

---

## Database (PostgreSQL 16 + Drizzle ORM)
**Schema**: `backend/src/db/schema.ts`

**Tables**:
- `users`: User profiles, email, name, avatar
- `sessions`: Auth sessions with 7-day expiration
- `genres`, `categories`, `featured_slides`: Dynamic content management
- `favorites`: User favorite songs
- `playlists`: User playlists
- `playlist_songs`: Many-to-many playlist track associations with sort order
- `history`: Play history
- `search_history`: User query history
- `user_settings`: Autoplay, theme, quality, crossfade preferences
- `uploads`: Custom uploaded audio tracks
- `lyrics_cache`: Cached plain and synchronized LRC lyrics
- `feed_cache`, `search_cache`, `youtube_cache`: High-performance query caching

---

## Development Commands
```bash
# Backend dev server
cd backend
npm run dev

# Backend typecheck
cd backend
npx tsc --noEmit

# Frontend dev server
cd frontend
npm start

# Frontend typecheck
cd frontend
npx tsc --noEmit

# Frontend production build
cd frontend
npm run build
```
