# 🎵 Music — Premium Music Streaming Web Application

[![React](https://img.shields.io/badge/React-19.0-61DAFB?style=flat&logo=react)](https://reactjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat&logo=typescript)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-20+-339933?style=flat&logo=node.js)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-4.21-black?style=flat&logo=express)](https://expressjs.com/)
[![Drizzle%20ORM](https://img.shields.io/badge/Drizzle_ORM-0.38-C5F74F?style=flat&logo=drizzle)](https://orm.drizzle.team/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat&logo=postgresql)](https://www.postgresql.org/)
[![TailwindCSS](https://img.shields.io/badge/TailwindCSS-3.4-38B2AC?style=flat&logo=tailwind-css)](https://tailwindcss.com/)
[![License](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Music** is a modern, high-performance music streaming web application built with **100% TypeScript**, featuring **React 19**, **Node.js + Express**, **Drizzle ORM**, **PostgreSQL 16**, **pgAdmin 4**, **Radix UI**, and **TailwindCSS**. It delivers an immersive, ultra-responsive music experience with synchronized real-time lyrics, full-length audio streaming, user uploads, custom playlists, and multi-language support.

---

## ✨ Features

- 🎧 **Dual Playback Engine**: Seamless HTML5 audio streaming with Web Audio API limiter (+2.25x gain stage) and automated YouTube iframe fallback.
- 📜 **Real-time Synced Lyrics**: Auto-scrolling lyrics synchronized with current playback, with manual lyrics search fallback.
- 🎨 **Dynamic Hero Carousel**: Automatically curates personalized mixes and smoothly cycles across top trending genres (*Pop, R&B, Rock, Hip-Hop, Dance, K-Pop, Jazz*).
- 🔒 **In-App Authentication**: Google OAuth and demo authentication with session and bearer token support.
- 👥 **100% Multi-User Isolation**: Strictly scoped relational tables (playlists, playlist songs, favorites, listening history, search history, user settings, audio uploads).
- 🌐 **Multi-Language Support**: Localized UI in English (`en`), Filipino (`fil`), Spanish (`es`), and French (`fr`).
- 📁 **Personal Audio Uploads**: Upload your own audio files (`.mp3`, `.m4a`, `.wav`) with custom artwork.
- 🐘 **PostgreSQL & Drizzle ORM**: Fully typed schema with relational integrity, foreign key cascades, and pgAdmin 4 management GUI.
- 🛡️ **100% Type-Safe**: Zero JavaScript source files in both frontend and backend.

---

## 🛠️ Tech Stack

### Frontend (`/frontend`)
- **Framework**: React 19 + TypeScript (`.tsx` / `.ts`)
- **Router**: React Router 7
- **Styling**: TailwindCSS, Radix UI Primitives, Lucide Icons
- **State Management**: React Context API (`AuthContext`, `PlayerContext`, `DataContext`, `LanguageContext`, `UIContext`)
- **HTTP Client**: Axios with automatic Bearer token interceptor

### Backend (`/backend`)
- **Runtime**: Node.js (v20+) + Express + TypeScript (`.ts`)
- **ORM & Database**: Drizzle ORM + PostgreSQL 16
- **Database GUI**: pgAdmin 4 (Docker container)
- **Audio & Media Integration**: iTunes API, YouTube resolution, lrclib.net (LRC parser & synced lyrics)
- **File Uploads**: Multer with localized static audio storage

---

## 🚀 Quick Start

### ⚡ One-Command Start
Run all services (PostgreSQL 16, pgAdmin 4, Backend, and Frontend) with a single command from the project root:
```bash
npm run dev
```
- Starts the database stack via Docker Compose (`music-postgres` on port 5432 and `music-pgadmin` on port 5050).
- Launches the Express TypeScript backend on [http://localhost:5000/api](http://localhost:5000/api).
- Automatically opens the React 19 web app on **[http://localhost:3000](http://localhost:3000)**.
- Press `Ctrl + C` to stop all services simultaneously.

---

### 🛠️ Manual Setup

#### 1. Start Database & pgAdmin (Docker)
```bash
# Network
docker network create music-net

# PostgreSQL 16
docker run -d --name music-postgres --network music-net -p 5432:5432 -e POSTGRES_USER=music -e POSTGRES_PASSWORD=music -e POSTGRES_DB=music postgres:16-alpine

# pgAdmin 4 Web GUI (Port 5050)
docker run -d --name music-pgadmin --network music-net -p 5050:80 -e PGADMIN_DEFAULT_EMAIL=admin@music.local -e PGADMIN_DEFAULT_PASSWORD=musicadmin dpage/pgadmin4:latest
```

#### 2. Backend Setup
```bash
cd backend
npm install
npx drizzle-kit push
npm run seed       # Seeds genres, categories, slides, artists, and demo user
npm run dev        # Starts backend on http://localhost:5000/api
```

#### 3. Frontend Setup
```bash
cd frontend
npm install
npm start          # Starts frontend on http://localhost:3000
```

---

## 🐘 Database Management (pgAdmin 4)
- **URL**: [http://localhost:5050](http://localhost:5050)
- **Email**: `admin@music.local`
- **Password**: `musicadmin`
- **Host**: `music-postgres` (or `localhost` if connecting directly)
- **Port**: `5432`
- **Database / User / Password**: `music` / `music` / `music`

---

## 📂 Project Structure

```
Music/
├── backend/
│   ├── src/
│   │   ├── db/
│   │   │   ├── index.ts           # Drizzle ORM client connection
│   │   │   ├── schema.ts          # Relational PostgreSQL schemas
│   │   │   └── seed.ts            # Database seeder
│   │   ├── middleware/
│   │   │   └── auth.ts            # Bearer token & session auth middleware
│   │   ├── routes/
│   │   │   ├── auth.ts            # Auth & session endpoints
│   │   │   ├── content.ts         # Feed, genres, categories, slides
│   │   │   ├── favorites.ts       # Favorites CRUD
│   │   │   ├── history.ts         # Play history
│   │   │   ├── lyrics.ts          # lrclib synced/plain lyrics with DB caching
│   │   │   ├── music.ts           # Search, YouTube resolver, iTunes feed
│   │   │   ├── playlists.ts       # Playlist & playlist songs CRUD
│   │   │   ├── settings.ts        # User settings
│   │   │   └── uploads.ts         # Audio file uploads
│   │   ├── services/              # External API & caching services
│   │   ├── server.ts              # Express application entrypoint
│   │   └── types.ts               # Core backend type declarations
│   ├── drizzle.config.ts          # Drizzle kit configuration
│   ├── package.json
│   └── tsconfig.json
├── frontend/
│   ├── src/
│   │   ├── components/            # UI components, Radix primitives, Player, Lyrics
│   │   │   ├── cards/             # AlbumCard, ArtistCard, MixCard, PlaylistCard
│   │   │   ├── modals/            # CreatePlaylist, AddToPlaylist, Upload, etc.
│   │   │   └── ui/                # 14 Radix UI primitives
│   │   ├── context/               # Auth, Player, Data, Language, UI contexts
│   │   ├── lib/                   # Axios API client, utils, formatters
│   │   ├── pages/                 # Home, Library, Search, Profile, Settings, etc.
│   │   ├── types/                 # Shared frontend TypeScript interfaces
│   │   ├── App.tsx                # App routes & layout wrapper
│   │   └── index.tsx              # React DOM entrypoint
│   ├── package.json
│   └── tsconfig.json
├── start.bat                      # One-click startup script (Docker + Backend + Frontend)
├── stop.bat                       # One-click shutdown script
└── README.md
```

---

## 📜 License
This project is licensed under the MIT License.
