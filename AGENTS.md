# AuraVibe Agent Instructions

This document helps AI coding agents be immediately productive in the AuraVibe music application (Python FastAPI backend + React 19 frontend).

**Last Updated**: August 30, 2026  
**Status**: Production-ready with active development  
**See Also**: [AUTH_FLOW_ANALYSIS.md](AUTH_FLOW_ANALYSIS.md) • [IMPLEMENTATION_SUMMARY.md](IMPLEMENTATION_SUMMARY.md) • [MUSIC_LYRICS_IMPROVEMENTS.md](MUSIC_LYRICS_IMPROVEMENTS.md)

## Quick Start

### Local Setup
```bash
# Backend (port 5000)
cd backend
python -m pip install -r requirements.txt
python -m uvicorn server:app --reload

# Frontend (port 3000)
cd frontend
npm install
npm start

# Run tests
cd backend && python -m pytest -n 2 --dist loadscope  # Parallel pytest
```

### Environment
- **Backend**: FastAPI + MongoDB (motor async), Emergent object storage, OAuth via Emergent
- **Frontend**: React 19 + Vite/Craco, Radix UI primitives + TailwindCSS, Context API
- **Auth**: Bearer tokens (localStorage) or httpOnly session cookies (7-day expiry)
- **Test User**: `user_testdemo001` / token `testtoken_demo_123456`

---

## AI Agent Capabilities & Scope

### ✅ AI Agents Should
- Modify code in `backend/server.py` (FastAPI endpoints) and `frontend/src/` (React components)
- Add new features: endpoints, context providers, UI components, API integrations
- Fix bugs: debug backend async issues, React state issues, API connectivity
- Refactor: improve code organization, add type hints, optimize performance
- Write tests: add pytest tests in `backend/tests/backend_test.py`, Jest tests in `frontend/`
- Update documentation when making significant changes
- Use existing patterns: async/await (backend), Context API (frontend), Radix UI (components)

### ⚠️ AI Agents Should NOT
- Modify deployment configuration without explicit request
- Change environment variables in `.env` (read-only in most environments)
- Modify MongoDB schemas without updating backend Pydantic models
- Deploy to production (local testing only)
- Modify external service integrations (iTunes, YouTube, lrclib.net) without understanding current contracts

---

## Architecture

### Backend (FastAPI)
**File**: `backend/server.py` (~700 lines, single entry point)

**Core Components**:
- **Music APIs**: iTunes integration, YouTube resolution, lyrics fetching
- **Auth**: OAuth callback, session management, user profile
- **Collections**: Favorites, playlists, history, uploads, settings
- **Object Storage**: PUT/GET via Emergent HTTP adapter (`/objstore/api/v1/storage/objects/{path}`)

**Key Endpoints** (31 total):
| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/auth/*` | POST/GET | OAuth flow, session, user profile |
| `/music/feed` | GET | Genre-based home feed (cached 30min) |
| `/music/search` | GET | Search songs/artists/albums from iTunes |
| `/music/genre/{genre}` | GET | Genre-filtered song list |
| `/music/youtube` | GET | Resolve YouTube video IDs for songs |
| `/lyrics` | GET | Fetch synced/plain lyrics from lrclib.net |
| `/favorites/*` | GET/POST/DELETE | Favorite song management |
| `/playlists/*` | GET/POST/PUT/DELETE | Playlist CRUD |
| `/history` | GET/POST | Play history tracking |
| `/uploads` | POST/GET | User audio uploads |
| `/settings` | GET/PUT | User preferences (autoplay, theme, etc.) |

### Frontend (React 19)
**Root**: `frontend/src/`

**State Management** (4 Context Providers):
1. **AuthContext** (`context/AuthContext.js`):
   - `user`, `loading`, `checkAuth()`, `logout()`
   - Reads bearer token from `localStorage.av_token`

2. **PlayerContext** (`context/PlayerContext.js`):
   - `queue[]`, `currentIndex`, `isPlaying`, `progress`, `volume`
   - Dual engines: YouTube IFrame + HTML5 Audio (fallback)
   - Syncs to `localStorage.av_*` (queue, volume, index, favorites)

3. **DataContext** (`context/DataContext.js`):
   - `favorites` (Set), `playlists`, `history`, `uploads`, `settings`
   - Memoized favorites for O(1) lookups

4. **UIContext** (`context/UIContext.js`):
   - Modal visibility flags: `createPlaylistOpen`, `addToPlaylistOpen`, `uploadOpen`, `renamePlaylistOpen`
   - `promptSignIn()` to trigger SignInDialog

**Component Organization**:
```
src/components/
├── cards/         → AlbumCard, ArtistCard, MixCard, PlaylistCard
├── modals/        → CreatePlaylistModal, AddToPlaylistModal, UploadModal, RenamePlaylistModal, FeedbackModal
├── ui/            → Radix primitives (40+ files: dialog, button, input, tabs, etc.)
├── Smart Components:
│   ├── AppLayout.js    → Main grid layout (sidebar + main + player)
│   ├── Sidebar.js      → Navigation with auth state
│   ├── MusicPlayer.js  → Playback controls
│   ├── QueuePanel.js   → Queue management
│   ├── SongList.js     → Virtualized song grid
│   ├── SongRow.js      → Single song (play, favorite, actions)
│   ├── Lyrics.js       → Synced lyrics display (calls GET /lyrics)
│   └── AccountMenu.js  → User profile dropdown
└── Pages:
    ├── Home.js, Library.js, Profile.js, Settings.js, etc.
    └── (Routed via react-router-dom in App.js)
```

**Key Libraries**:
- **React Router 7**: Client-side routing
- **Radix UI**: Unstyled accessible primitives
- **TailwindCSS**: Utility-first styling (dark theme, `bg-background`, `text-foreground`)
- **React Hook Form + Zod**: Form validation
- **Axios**: HTTP client (Bearer interceptor in `lib/api.js`)
- **Lucide React**: Icon library

---
<!-- -->
## Music Availability & Lyrics Strategy

### Current Flow
1. **Music Sources**:
   - **iTunes API** (`itunes_search` → `https://itunes.apple.com/search`): Requires `previewUrl` (30-sec) + `trackName`
   - **YouTube Fallback** (`/music/youtube` → screen-scrape → get video IDs)
   - **User Uploads**: Via `/uploads` endpoint (stored in object storage)

2. **Lyrics Flow**:
   - **Primary**: lrclib.net (`/api/get` with title/artist/duration)
   - **Fallback Search**: lrclib.net `/api/search` if direct match fails
   - **No Hit**: Returns `{found: false, synced: [], plain: ""}`

### Issues & Solutions

#### Problem 1: Not All iTunes Songs Have Preview URLs
**Impact**: Some tracks disappear from feed/search if preview unavailable
**Solution**:
- Filter out preview-less songs earlier (done in `normalize_track`)
- Add YouTube as fallback audio source when preview missing
- Improve iTunes query to include tracks without preview (separate branch)

#### Problem 2: Lyrics Coverage Gap
**Impact**: Many songs, especially newer releases, missing lyrics on lrclib.net
**Solutions**:
1. **Caching**: Store fetched lyrics in MongoDB `lyrics_cache` collection
   ```python
   # Add to backend
   class LyricsCache(BaseModel):
       id: str  # "artist|title"
       synced: List[Dict] = []
       plain: str = ""
       found: bool
       cached_at: datetime
   
   # Modify get_lyrics to check cache before API call
   # Populate cache via background task on feed generation
   ```

2. **Fallback Providers**:
   ```python
   # Try multiple APIs:
   # 1. lrclib.net (current)
   # 2. Genius API (requires token, more coverage)
   # 3. AZLyrics.com scrape (no auth, good coverage)
   ```

3. **Graceful Degradation**:
   - If synced unavailable, show plain lyrics
   - If both unavailable, return generic message (current behavior OK)
   - Consider pre-generating fallback lyrics during feed build

#### Problem 3: Performance & Rate Limiting
**Impact**: Each lyric load calls external API (12s timeout), slow page load
**Solution**:
- Cache hits (see #2)
- Lazy-load lyrics (show only for now-playing song) ✓ (already done)
- Pre-cache feed songs' lyrics on `/music/feed` call via background task

#### Problem 4: Data Freshness
**Impact**: Feed cached 30min, may miss new songs
**Solution**:
- Reduce cache TTL to 5-10 min during testing
- Add `/music/feed?refresh=true` force-refresh param
- Implement incremental updates (only new songs)

---

## Development Conventions

### Code Style
- **Backend**: Async/await, type hints (Pydantic), FastAPI decorators
- **Frontend**: React hooks, functional components, prop drilling via Context
- **Naming**: camelCase (JS), snake_case (Python)
- **localStorage keys**: Prefix with `av_` (av_token, av_queue, av_volume, av_favorites)

### Testing
- **Backend**: pytest + xdist, session-scoped fixtures, Bearer auth in headers
  - Run: `pytest -n 2 --dist loadscope` (2 parallel workers)
  - Test file: `backend/tests/backend_test.py`
  - Test user: `user_testdemo001` / `testtoken_demo_123456`
- **Frontend**: Jest + React Testing Library, data-testid registry
  - Run: `npm test`
  - Test IDs stored in `frontend/src/constants/testIds/`

### Component Patterns
**Smart Components** (use contexts):
```jsx
import { useAuth } from "@/context/AuthContext";
import { usePlayer } from "@/context/PlayerContext";
import { useData } from "@/context/DataContext";
import { useUI } from "@/context/UIContext";

export function MyComponent() {
  const { user } = useAuth();
  const { queue, play } = usePlayer();
  // ...
}
```

**UI Primitives** (from `components/ui/`):
```jsx
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
// No prop drilling, compose Radix primitives
```

**Validation** (React Hook Form + Zod):
```jsx
const schema = z.object({ name: z.string().min(1) });
const { control, handleSubmit } = useForm({ resolver: zodResolver(schema) });
```

### API Patterns
**Backend Endpoint**:
```python
@api_router.get("/feature")
async def my_endpoint(user: User = Depends(get_current_user)):
    # user is None if unauthenticated; handle gracefully
    return {"result": "ok"}
```

**Frontend API Call**:
```javascript
import { api } from "@/lib/api";
api.get("/feature").then(r => console.log(r.data));
api.post("/feature", {payload}).catch(e => console.error(e.response?.data));
```
(Bearer token added automatically by axios interceptor in `lib/api.js`)

### Quick Commands Reference
```bash
# Backend setup & run
cd backend
python -m pip install -r requirements.txt
python -m uvicorn server:app --reload

# Run tests (2 parallel workers)
cd backend && python -m pytest -n 2 --dist loadscope

# Frontend setup & run
cd frontend
npm install
npm start

# Frontend tests
npm test

# Format code
black backend/  # Python
prettier frontend/src --write  # JavaScript (if configured)

# Debug: Check if backend is running
curl http://localhost:5000/api/

# Debug: Check auth
curl -H "Authorization: Bearer testtoken_demo_123456" http://localhost:5000/api/auth/me
```

### Design System
- **Colors**: `#050505` (bg-black), `#121212` (bg-surface), `#FF3366` (accent coral)
- **Typography**: Outfit (headings), Manrope (body), JetBrains Mono (code)
- **Spacing**: Generous (p-8 to p-12), sidebar `w-64`, player `h-24`
- **Responsive**: Hidden sidebar mobile, `MobileNav` fixed bottom, main `md:ml-64`
- **Interactions**: `hover:scale-105`, `active:scale-95`, `transition-all 300ms`

---

## Common Tasks

### Add a New Music Source
1. Add function to `backend/server.py` (e.g., `async def spotify_search(term)`)
2. Call from `/music/search` alongside iTunes
3. Normalize track structure to `Song` model
4. Return combined results

### Add a New Endpoint
1. Define Pydantic model (if POST/PUT)
2. Create `@api_router.{get|post|delete}("/path")` async function
3. Use `Depends(get_current_user)` for auth
4. Test via `backend/tests/backend_test.py`
5. Call from frontend via `api.get("/path")`

### Cache Lyrics
1. Add `lyrics_cache` MongoDB collection schema
2. Modify `/lyrics` to check cache first, populate on miss
3. Add background task to pre-cache feed songs
4. Set TTL index for auto-expiry (e.g., 30 days)

### Improve Lyrics Coverage
1. Add Genius API integration (token in `.env`)
2. Create `async def fetch_lyrics_from_genius(title, artist)`
3. Chain fetchers: lrclib → Genius → fallback
4. Test with songs known to be in Genius but not lrclib

### Add User Preference
1. Add field to `UserSettings` Pydantic model
2. Create/update `/settings` PUT endpoint
3. Store in MongoDB `users` collection
4. Read in `UIContext` or component
5. Sync to localStorage for offline

---

## Debugging Tips

### Lyrics Not Showing
- Check if lrclib.net is accessible: `curl 'https://lrclib.net/api/search?q=artist%20title'`
- Verify song title/artist passed to `/lyrics` endpoint
- Check browser DevTools Network tab for `/api/lyrics` response

### Music Feed Empty
- Verify iTunes API connectivity: `curl 'https://itunes.apple.com/search?term=pop&media=music&limit=5'`
- Check backend logs for iTunes timeout/error
- Verify `_feed_cache` is populated (should log "Feed cache hit/miss")

### Songs Not Playing
- Check if YouTube or preview URL accessible
- Verify YouTube IFrame loaded: check for `window.YT` in console
- Ensure CORS headers allow audio playback

### Auth Issues
- Clear `localStorage.av_token` and retry login
- Check Bearer token in Network tab request headers
- Verify `/auth/me` returns user object (indicates valid token)

---

## File Structure Reference

### Backend
```
backend/
  server.py              # FastAPI app, 31 endpoints, ~700 lines
  requirements.txt       # Dependencies (fastapi, motor, httpx, pydantic, etc.)
  pytest.ini             # Test config
  tests/backend_test.py  # Pytest suite
  .env                   # Secrets (MONGO_URL, DB_NAME, EMERGENT_KEY, CORS_ORIGINS)
```

### Frontend
```
frontend/
  package.json           # Scripts (start, build, test)
  craco.config.js        # Webpack/PostCSS config
  tailwind.config.js     # TailwindCSS theme (colors, spacing, fonts)
  src/
    App.js               # Root component, React Router setup
    index.js             # ReactDOM render, provider setup
    lib/
      api.js             # Axios + Bearer interceptor
      format.js          # Time/date formatters
      utils.js           # cn() (clsx + tailwind-merge)
    context/
      AuthContext.js, PlayerContext.js, DataContext.js, UIContext.js
    components/
      ui/                # Radix primitives (40+ files)
      cards/             # AlbumCard, ArtistCard, MixCard, PlaylistCard
      modals/            # CreatePlaylistModal, AddToPlaylistModal, UploadModal, etc.
      [Smart Components: Sidebar, MusicPlayer, Lyrics, SongList, etc.]
    pages/               # Route components (Home, Library, Profile, Search, Settings)
    constants/testIds/   # Test ID registry by feature
    public/index.html    # HTML entry point
```

---

## Key Metrics & Targets

| Metric | Current | Target |
|--------|---------|--------|
| Music Feed Coverage | All iTunes songs with preview | 100% (including user uploads) |
| Lyrics Availability | lrclib.net only | 85%+ (lrclib + Genius + fallback) |
| Lyrics Load Time | <100ms (cached) / 3-5s (API) | <100ms (cached) |
| Cache Hit Rate | ~85% (in-memory, session-scoped) | 95%+ (distributed, persistent) |
| Supported Formats | 30-sec iTunes preview, YouTube | Preview + YouTube + User MP3/M4A/WAV |

**Note**: In-memory cache resets on server restart. Current performance is excellent for typical usage.

---

## Project Status & Completed Items

### ✅ Completed (As of August 30, 2026)
1. **Lyrics Caching System** — In-memory cache + structured logging (see [IMPLEMENTATION_SUMMARY.md](IMPLEMENTATION_SUMMARY.md))
2. **Improved Lyrics Fetching** — Robust LRC parser, fallback architecture ready for Genius/AZLyrics
3. **Better Error Handling** — Detailed logging and graceful degradation for all music sources
4. **Auth Flow Complete** — OAuth via Emergent, session management, user profiles (see [AUTH_FLOW_ANALYSIS.md](AUTH_FLOW_ANALYSIS.md))
5. **Music Feed Generation** — 8 genres × 14 songs/genre, 30-min cache, iTunes + YouTube sources
6. **All UI Components** — 40+ Radix primitives, modals, smart components fully functional

### 🎯 In Progress / Planned
1. **Distributed Lyrics Cache** — Upgrade from in-memory to MongoDB (optional, performance is good)
2. **Genius API Integration** — Add token, chain fetchers for +10% coverage on newer songs
3. **Pre-Cache Feed Songs** — Background task to warm lyrics cache during feed generation
4. **YouTube Fallback** — Auto-resolve YouTube IDs for songs missing iTunes preview URLs
5. **Lyrics Search UI** — Component in Lyrics.js for manual lyric source selection

---

## Next Steps for Full Coverage

**Priority Order** (based on impact & effort):

1. **[PRIORITY] Implement Distributed Lyrics Cache** (Optional, Nice-to-Have)
   - Upgrade from in-memory to MongoDB `lyrics_cache` collection + TTL index
   - Modify `/lyrics` endpoint to check/populate persistent cache
   - Expected improvement: Survive server restarts, enable multi-instance deployment

2. **Add Genius API Fallback** (Medium Effort)
   - Register Genius API token, integrate into `/lyrics` chain
   - Create `async def fetch_lyrics_from_genius(title, artist)` 
   - Chain: lrclib → Genius → fallback
   - Expected improvement: +10% coverage for newer songs

3. **Pre-Cache Feed Songs** (Low Effort)
   - Run background task after `/music/feed` builds mixes
   - Fetch lyrics for top 5 songs per genre during feed generation
   - Expected outcome: Instant lyrics display when user opens Lyrics panel

4. **YouTube Fallback for Missing Previews** (Medium Effort)
   - Extend `normalize_track()` to resolve YouTube if iTunes preview missing
   - Call `GET /music/youtube` automatically for fallback
   - Reduces feed filter-out rate for niche/independent artists

5. **Add Lyrics Search UI** (Low Effort)
   - Component in `Lyrics.js` to search lrclib for alternatives
   - Helps when auto-match fails (wrong artist spelling, etc.)
   - Quick win for user experience

---

## Contact & Support
- Backend bugs: Check `backend/pytest.ini` and test with `pytest -n 2`
- Frontend issues: Check Network tab, localStorage, provider hierarchy
- Lyrics/music unavailable: Verify external APIs (iTunes, lrclib.net, YouTube) are accessible
