# 🎵 Music — Your Sound. Your Space.

[![React](https://img.shields.io/badge/React-19.0-61DAFB?style=flat&logo=react)](https://reactjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat&logo=typescript)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-20+-339933?style=flat&logo=node.js)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-4.21-black?style=flat&logo=express)](https://expressjs.com/)
[![Drizzle%20ORM](https://img.shields.io/badge/Drizzle_ORM-0.38-C5F74F?style=flat&logo=drizzle)](https://orm.drizzle.team/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat&logo=postgresql)](https://www.postgresql.org/)
[![TailwindCSS](https://img.shields.io/badge/TailwindCSS-3.4-38B2AC?style=flat&logo=tailwind-css)](https://tailwindcss.com/)
[![License](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

A modern full-stack music streaming web application built with **React 19**, **Node.js**, **Drizzle ORM**, and **PostgreSQL**. Designed with a sleek dark-mode interface, real-time synchronized lyrics, full-track playback, custom uploads, and multi-language support.

---

## 🌟 What's Inside

- 🎧 **Smart Audio Playback**: Instant audio streaming with automated YouTube playback fallback so you can listen to full songs from start to finish.
- 📜 **Real-time Synced Lyrics**: Karaoke-style synchronized lyrics that automatically scroll along with the music (powered by lrclib.net), plus manual lyric search.
- 🎨 **Dynamic Home Feed**: Personalized hero banner cycling through trending genres (*Pop, R&B, Rock, Hip-Hop, Dance, K-Pop, Jazz*) and featured tracks.
- 📁 **Personal Library**: Create and curate custom playlists, save favorite tracks, view recent listening history, and upload your own `.mp3` / `.wav` / `.m4a` files with custom album art.
- 💳 **Stripe Subscriptions**: Seamless Stripe Checkout flow and Customer Portal integration for upgrading accounts to Premium (HD audio, unlimited uploads, and Gold PRO badge).
- 🌐 **Multi-Language Support**: Switch on the fly between English (`en`), Filipino / Tagalog (`fil`), Spanish (`es`), and French (`fr`).
- 🔒 **User Accounts**: Clean authentication with persistent sessions, demo accounts, and personalized data isolation for each listener.

---

## 🛠️ Built With

### Frontend (`/frontend`)
- **React 19** with strict TypeScript
- **TailwindCSS** + **Radix UI** primitives for accessible, responsive components
- **React Router 7** for smooth client-side routing
- **Context API** for clean state management (Auth, Player, Data, Language, UI)
- **Lucide Icons** for modern iconography

### Backend (`/backend`)
- **Node.js (v20+)** & **Express** with TypeScript
- **PostgreSQL 16** managed through **Drizzle ORM**
- **Docker Compose** running PostgreSQL and pgAdmin 4
- **Stripe API** for handling payments and subscriptions
- **lrclib.net & iTunes API** for music metadata and lyrics caching
- **Multer** for handling local audio and cover art uploads

---

## 🚀 Getting Started

### Prerequisites
Make sure you have the following installed on your machine:
- [Node.js](https://nodejs.org/) (v20 or higher recommended)
- [Docker Desktop](https://www.docker.com/) (running, for PostgreSQL and pgAdmin)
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

To stop everything, simply press `Ctrl + C` in the terminal.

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
npm run seed       # Populates initial genres, categories, and a demo account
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
Music/
├── backend/
│   ├── src/
│   │   ├── db/            # Connection, Drizzle relational schema, and seed script
│   │   ├── middleware/    # Auth token & session verification
│   │   ├── routes/        # Express route handlers (auth, music, lyrics, user, subscription)
│   │   ├── services/      # Business logic (Stripe, YouTube resolver, lyrics, storage)
│   │   ├── types.ts       # Backend types and interfaces
│   │   └── server.ts      # Express app configuration
│   ├── drizzle.config.ts  # Drizzle kit configuration
│   ├── package.json
│   └── tsconfig.json
├── frontend/
│   ├── src/
│   │   ├── components/    # Reusable UI elements, player bar, modals, and song rows
│   │   ├── context/       # React Contexts (Auth, Player, Data, UI, Language)
│   │   ├── lib/           # Axios client, helpers, and formatters
│   │   ├── pages/         # Views: Home, Search, Library, Profile, Settings, etc.
│   │   ├── types/         # Shared TypeScript interfaces
│   │   ├── App.tsx        # App layout and route definitions
│   │   └── index.tsx      # React root entry point
│   ├── package.json
│   └── tsconfig.json
├── docker-compose.yml     # PostgreSQL 16 & pgAdmin 4 containers
└── package.json           # Root scripts to orchestrate the entire app
```

---

## 🤝 Contributing
Contributions, issues, and feature ideas are welcome! Feel free to check the [issues page](https://github.com/Lyshandave/Music/issues) if you'd like to contribute.

---

## 📜 License
This project is open-source under the [MIT License](LICENSE).
