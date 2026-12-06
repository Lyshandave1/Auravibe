# 🎵 AuraVibe — Premium Music Streaming Web Application

[![React](https://img.shields.io/badge/React-19.0-61DAFB?style=flat&logo=react)](https://reactjs.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.110-009688?style=flat&logo=fastapi)](https://fastapi.tiangolo.com/)
[![TailwindCSS](https://img.shields.io/badge/TailwindCSS-3.4-38B2AC?style=flat&logo=tailwind-css)](https://tailwindcss.com/)
[![MongoDB](https://img.shields.io/badge/MongoDB-Async%20Motor-47A248?style=flat&logo=mongodb)](https://www.mongodb.com/)
[![License](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**AuraVibe** is a modern, high-performance music streaming web application built with **React 19**, **FastAPI**, **Radix UI**, and **MongoDB**. It delivers an immersive, ultra-responsive music experience with synchronized real-time lyrics, full-length audio streaming, user uploads, custom playlists, and multilingual support.

---

## ✨ Features

- 🎧 **Full-Length Song Streaming**: Seamless playback powered by intelligent audio resolution with zero lag and full track intros.
- 📜 **Real-time Synced Lyrics**: Auto-scrolling lyrics synchronized with the music, with manual lyrics search support.
- 🎨 **Dynamic Hero Carousel**: Automatically curates your personalized *"Heavy Rotation"* mix and smoothly cycles across top trending genres (*Pop, R&B, Rock, Hip-Hop, Dance, K-Pop, Jazz*).
- 🔒 **In-App Popup Authentication**: Google OAuth login and account switcher inside a centered popup window without reloading the web page.
- 👥 **100% Multi-User Isolation**: Strictly scoped user data (playlists, favorites, listening history, search history, and audio uploads).
- 🌐 **Multi-Language Support**: Real-time localized UI in English (`en`), Filipino (`fil`), Spanish (`es`), and French (`fr`).
- 📁 **Personal Audio Uploads**: Upload your own audio files (`.mp3`, `.m4a`, `.wav`) with custom artwork.
- 🎛️ **Modern Player Controls**: Dual playback engine, dynamic volume, queue management, shuffle, repeat, and crossfade settings.

---

## 🛠️ Tech Stack

### Frontend
- **Framework**: React 19 + React Router 7
- **Styling**: TailwindCSS, Radix UI Primitives, Lucide Icons
- **State Management**: React Context API (`AuthContext`, `PlayerContext`, `DataContext`, `LanguageContext`, `UIContext`)
- **HTTP Client**: Axios with automatic Bearer token interceptor

### Backend
- **Framework**: FastAPI (Python async/await)
- **Database**: MongoDB with Motor (Async Driver)
- **Audio & Media Integration**: iTunes API, YouTube resolution, lrclib.net (LRC parser & synced lyrics)
- **Storage**: Emergent Object Storage integration

---

## 🚀 Quick Start

### ⚡ One-Command Start (Windows)
Run all 3 services (MongoDB, Backend, and Frontend) with a single command:
```powershell
cd c:\Users\Dave\Documents\Projects\AuraVibe
.\start.bat
```
*Or simply double-click **`start.bat`** in Windows Explorer.*

---

### 🛠️ Manual Setup

#### 1. Prerequisites
- **Node.js**: v18+ and `npm`
- **Python**: 3.10+
- **MongoDB**: Running locally at `mongodb://localhost:27017` (or `docker start auravibe-mongo`)

#### 2. Backend Setup
```bash
cd backend
python -m pip install -r requirements.txt
python -m uvicorn server:app --host 0.0.0.0 --port 5000 --reload
```

#### 3. Frontend Setup
```bash
cd frontend
npm install
npm start
```
Open **[http://localhost:3000](http://localhost:3000)** in your browser.

---

## Music providers

AuraVibe uses a compliant multi-source playback chain:

- **Audius** — enabled by default; direct full-track streams from the Audius open catalog.
- **Personal uploads** — enabled for signed-in users; optional plain or synced LRC lyrics can be supplied during upload.
- **Jamendo** — optional independent/Creative Commons catalog. Set `JAMENDO_CLIENT_ID` in the backend environment.
- **Navidrome** — optional self-hosted personal library. Set `NAVIDROME_URL`, `NAVIDROME_USERNAME`, and `NAVIDROME_PASSWORD` in the backend environment.
- **iTunes/Deezer + YouTube** — catalog metadata, previews, and an embed-based fallback. Publisher, device, and browser restrictions still apply.
- **LRCLIB** — synced/plain lyric lookup, with uploaded and Navidrome lyrics preferred when available.

Provider status is available at `GET /api/music/providers`. External credentials are read only by the backend and must never be placed in frontend code or committed to the repository. Track and lyric availability depends on each provider's catalog and licensing.

---

## 🧪 Testing

### Backend Automated Test Suite
```bash
cd backend
python -m pytest tests/backend_test.py
```
*All 16 test suites covering authentication, playback resolution, favorites, history, playlists, uploads, and settings run fully green.*

---

## 📂 Project Structure

```
AuraVibe/
├── backend/
│   ├── server.py              # FastAPI server (Endpoints, Auth, Music Resolvers)
│   ├── requirements.txt       # Python dependencies
│   ├── pytest.ini             # Test configurations
│   └── tests/
│       └── backend_test.py    # Automated test suite
├── frontend/
│   ├── public/                # Static assets & HTML template
│   └── src/
│       ├── components/        # Radix UI, Player, Lyrics, Sidebar, Cards, Modals
│       ├── context/           # React Context state providers
│       ├── lib/               # Axios API client, utils, formatters
│       ├── pages/             # Home, Library, Search, Profile, Settings
│       ├── App.js             # Routes & layout wrapper
│       └── index.css          # Tailwind & dark theme styling
└── README.md
```

---

## 📜 License
This project is licensed under the MIT License.

