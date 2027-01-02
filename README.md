# 🎵 Auravibe — Your Sound. Your Space.

[![React](https://img.shields.io/badge/React-19.0-61DAFB?style=flat&logo=react)](https://reactjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat&logo=typescript)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-20+-339933?style=flat&logo=node.js)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-4.21-black?style=flat&logo=express)](https://expressjs.com/)
[![Drizzle%20ORM](https://img.shields.io/badge/Drizzle_ORM-0.38-C5F74F?style=flat&logo=drizzle)](https://orm.drizzle.team/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat&logo=postgresql)](https://www.postgresql.org/)
[![TailwindCSS](https://img.shields.io/badge/TailwindCSS-3.4-38B2AC?style=flat&logo=tailwind-css)](https://tailwindcss.com/)
[![Windows EXE](https://img.shields.io/github/v/release/Lyshandave1/Auravibe?label=Windows%20EXE&logo=windows&color=8467F2)](https://github.com/Lyshandave1/Auravibe/releases/latest/download/auravibe-desktop.exe)
[![Android APK](https://img.shields.io/github/v/release/Lyshandave1/Auravibe?label=Android%20APK&logo=android&color=8467F2)](https://github.com/Lyshandave1/Auravibe/releases/latest/download/auravibe-mobile.apk)
[![License](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

> 💻 **Windows Desktop App:** [Download `auravibe-desktop.exe`](https://github.com/Lyshandave1/Auravibe/releases/latest/download/auravibe-desktop.exe) · 📱 **Android Mobile App:** [Download `auravibe-mobile.apk`](https://github.com/Lyshandave1/Auravibe/releases/latest/download/auravibe-mobile.apk) · 📦 [All Releases](https://github.com/Lyshandave1/Auravibe/releases) · 🌐 **Web App:** [auravibe-app.vercel.app](https://auravibe-app.vercel.app)

**Auravibe** is a modern full-stack music streaming web platform engineered with **React 19**, **Node.js**, **Express**, **Drizzle ORM**, and **PostgreSQL 16**. Designed with studio-grade audio streaming, dynamic feed curation, live synchronized karaoke lyrics, custom audio uploads, Pro subscriptions, comprehensive legal & data privacy compliance, and a responsive mobile-first UI.

---

## 🌟 Key Features

- 🎧 **Dual Hybrid Audio Engine**: Seamless audio streaming with HTML5 audio, Web Audio API limiter gain stage (+2.25x volume boost), and automatic YouTube Embedded Player API fallback for full-track streaming.
- 📜 **Real-Time Synced Lyrics**: Live karaoke-style synchronized lyrics powered by LRCLIB with high-performance PostgreSQL caching, plus plain lyric and manual search support.
- 🎨 **Dynamic Home Feed**: Personalized hero banner cycling through trending genres (*Pop, R&B, Rock, Hip-Hop, Dance, K-Pop, Jazz*), top artists, and curated category rails.
- 📁 **Personal Library & Custom Uploads**: Create and manage custom playlists, save favorite tracks, view listening history, and upload private `.mp3` / `.wav` / `.m4a` files with custom cover art.
- 💳 **Auravibe PRO Subscriptions**: Integrated Stripe Checkout and Customer Billing Portal for upgrading accounts to Pro (unlocking lossless 320kbps audio, unlimited uploads, and Gold PRO badges).
- 🌐 **Multi-Language Localization**: Seamless on-the-fly language switching between English (`en`), Filipino / Tagalog (`fil`), Spanish (`es`), and French (`fr`).
- ⚖️ **Legal & Privacy Compliance**: Clean, dedicated, and mobile-optimized Legal documentation (`/terms`, `/privacy`, `/legal`) compliant with the Digital Millennium Copyright Act (DMCA), Philippine Data Privacy Act of 2012 (RA 10173), and GDPR.
- 🔒 **User Accounts & Persistence**: Secure Firebase Google OAuth and guest demo listener sessions with PostgreSQL session persistence and strict data isolation.

---

## 🛠️ Tech Stack

### Frontend (`/frontend`)
- **React 19** with 100% strict TypeScript
- **TailwindCSS** + **Radix UI** primitives for accessible and responsive components
- **React Router 7** for declarative client-side routing
- **React Context API** for robust global state (`AuthContext`, `PlayerContext`, `DataContext`, `UIContext`, `LanguageContext`)
- **Lucide React** for crisp, scalable UI iconography
- **Sonner** for smooth, theme-aware toast notifications

### Backend (`/backend`)
- **Node.js (v20+)** & **Express** with TypeScript
- **PostgreSQL 16** orchestrated through **Drizzle ORM**
- **Docker Compose** managing PostgreSQL and pgAdmin 4 instances
- **Stripe API** for secure subscription billing
- **lrclib.net & iTunes APIs** for metadata, cover art, and synchronized lyrics
- **Multer** for private audio file and cover image uploads

---

## 🚀 Getting Started

### Prerequisites
Make sure you have the following installed on your machine:
- [Node.js](https://nodejs.org/) (v20 or higher recommended)
- [Docker Desktop](https://www.docker.com/) (running, for PostgreSQL and pgAdmin 4)
- Git

---

### ⚡ One-Command Start (Recommended)
You can start the entire stack — database, backend, and frontend — with a single command from the project root:

```bash
npm run dev
```

What this does:
1. Starts **PostgreSQL 16** (port `5432`) and **pgAdmin 4** (port `5050`) via Docker Compose.
2. Launches the **Express API** backend at [http://localhost:5000](http://localhost:5000).
3. Opens the **React** frontend at [http://localhost:3000](http://localhost:3000).

To stop all services, simply press `Ctrl + C` in the terminal.

---

### 🔧 Running Services Individually

If you prefer running the services separately during development:

#### 1. Start the Database
```bash
npm run db:up
```

#### 2. Start the Backend
```bash
cd backend
npm install
npx drizzle-kit push
npm run seed       # Populates initial genres, categories, and demo account
npm run dev        # Runs backend on http://localhost:5000
```

#### 3. Start the Frontend
```bash
cd frontend
npm install
npm start          # Runs frontend on http://localhost:3000
```

---

## 🐘 Database Management (pgAdmin 4)

A pre-configured pgAdmin 4 instance is included in the Docker setup:

- **URL**: [http://localhost:5050](http://localhost:5050)
- **Email**: `admin@music.local`
- **Password**: `musicadmin`

**PostgreSQL Connection Info:**
- **Host**: `music-postgres` (or `localhost`)
- **Port**: `5432`
- **Database / User / Password**: `music` / `music` / `music`

---

## 📂 Project Structure

```
Auravibe/
├── backend/
│   ├── src/
│   │   ├── db/            # Drizzle schemas, connection, and seed scripts
│   │   ├── middleware/    # Auth token & session verification
│   │   ├── routes/        # Express handlers (auth, music, lyrics, user, settings, uploads)
│   │   ├── services/      # Business logic (Stripe, YouTube resolver, lyrics, storage)
│   │   ├── types.ts       # Backend types and interfaces
│   │   └── server.ts      # Express server entry point
│   ├── drizzle.config.ts  # Drizzle kit configuration
│   ├── package.json
│   └── tsconfig.json
├── frontend/
│   ├── src/
│   │   ├── components/    # Reusable UI elements, player bar, modals, and navigation
│   │   ├── context/       # React Contexts (Auth, Player, Data, UI, Language)
│   │   ├── lib/           # Axios client, utils, formatters, and Stripe helpers
│   │   ├── pages/         # Views (Home, Search, Library, Profile, Settings, Legal, Upgrade)
│   │   ├── types/         # TypeScript interfaces and API schemas
│   │   ├── App.tsx        # Route definitions and application shell
│   │   └── index.tsx      # React root entry point
│   ├── package.json
│   └── tsconfig.json
├── docker-compose.yml     # PostgreSQL 16 & pgAdmin 4 container definitions
└── package.json           # Root orchestration scripts
```

---

## 📜 Legal & Compliance

Auravibe operates as an aggregator and music interface. Full-length audio streaming is delivered via official YouTube Embedded Player APIs, and metadata is retrieved from publicly available APIs. Auravibe does not store or distribute copyrighted audio files. 

For full details, review our in-app documentation:
- **Terms of Service**: `/terms`
- **Privacy Policy**: `/privacy`
- **Contact & DMCA Agent**: `support.auravibe@gmail.com`

---

## 🤝 Contributing
Contributions, issues, and feature ideas are welcome! Feel free to check the [issues page](https://github.com/Lyshandave/Auravibe/issues) if you'd like to contribute.

---

## 📄 License
This project is open-source under the [MIT License](LICENSE).
