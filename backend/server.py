from fastapi import FastAPI, APIRouter, HTTPException, Request, Response, Header, Query, UploadFile, File, Form, Depends
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from starlette.responses import Response as StarletteResponse, StreamingResponse
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
import time
import asyncio
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List, Optional, Any
import uuid
import httpx
import requests
from datetime import datetime, timezone, timedelta
import re
import json
import hashlib
import secrets
from urllib.parse import quote, urlparse

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

app = FastAPI()
api_router = APIRouter(prefix="/api")

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

# ---------------- Object Storage ----------------
STORAGE_BASE = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip() or "https://integrations.emergentagent.com"
STORAGE_URL = STORAGE_BASE.rstrip("/") + "/objstore/api/v1/storage"
EMERGENT_KEY = os.environ.get("EMERGENT_LLM_KEY")
APP_NAME = "auravibe"
storage_key = None

MIME_TYPES = {
    "mp3": "audio/mpeg", "m4a": "audio/mp4", "wav": "audio/wav", "ogg": "audio/ogg",
    "flac": "audio/flac", "aac": "audio/aac",
    "jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp", "gif": "image/gif",
}


def init_storage(force: bool = False):
    global storage_key
    if storage_key and not force:
        return storage_key
    resp = requests.post(f"{STORAGE_URL}/init", json={"emergent_key": EMERGENT_KEY}, timeout=30)
    resp.raise_for_status()
    storage_key = resp.json()["storage_key"]
    return storage_key


def put_object(path: str, data: bytes, content_type: str) -> dict:
    key = init_storage()
    resp = requests.put(
        f"{STORAGE_URL}/objects/{path}",
        headers={"X-Storage-Key": key, "Content-Type": content_type},
        data=data, timeout=120,
    )
    if resp.status_code == 404:
        key = init_storage(force=True)
        resp = requests.put(
            f"{STORAGE_URL}/objects/{path}",
            headers={"X-Storage-Key": key, "Content-Type": content_type},
            data=data, timeout=120,
        )
    resp.raise_for_status()
    return resp.json()


def get_object(path: str):
    key = init_storage()
    resp = requests.get(f"{STORAGE_URL}/objects/{path}", headers={"X-Storage-Key": key}, timeout=60)
    if resp.status_code == 404:
        key = init_storage(force=True)
        resp = requests.get(f"{STORAGE_URL}/objects/{path}", headers={"X-Storage-Key": key}, timeout=60)
    resp.raise_for_status()
    return resp.content, resp.headers.get("Content-Type", "application/octet-stream")


# ---------------- Models ----------------
class Song(BaseModel):
    id: str
    title: str
    artist: str
    album: str = ""
    coverUrl: str = ""
    audioUrl: str = ""
    duration: int = 0
    genre: str = ""
    source: str = "itunes"
    providerId: str = ""
    playbackMode: str = "resolver"
    availability: str = "fallback"
    license: str = ""
    sourceUrl: str = ""
    lyrics: str = ""


class PlaylistCreate(BaseModel):
    name: str
    description: str = ""


class PlaylistUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None


class ReorderBody(BaseModel):
    order: List[str]


class SettingsBody(BaseModel):
    theme: Optional[str] = None
    autoplay: Optional[bool] = None
    crossfade: Optional[bool] = None
    audioQuality: Optional[str] = None
    saveHistory: Optional[bool] = None
    personalized: Optional[bool] = None
    notifications: Optional[bool] = None
    language: Optional[str] = None


class ProfileUpdate(BaseModel):
    name: Optional[str] = None
    bio: Optional[str] = None
    picture: Optional[str] = None


# ---------------- Auth ----------------
async def get_current_user(request: Request, authorization: Optional[str] = Header(None)):
    token = request.cookies.get("session_token")
    if not token and authorization and authorization.startswith("Bearer "):
        token = authorization.split(" ", 1)[1]
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    session = await db.user_sessions.find_one({"session_token": token}, {"_id": 0})
    if not session:
        raise HTTPException(status_code=401, detail="Invalid session")
    expires_at = session["expires_at"]
    if isinstance(expires_at, str):
        expires_at = datetime.fromisoformat(expires_at)
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at < datetime.now(timezone.utc):
        raise HTTPException(status_code=401, detail="Session expired")
    user = await db.users.find_one({"user_id": session["user_id"]}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


async def optional_user(request: Request, authorization: Optional[str] = Header(None)):
    try:
        return await get_current_user(request, authorization)
    except HTTPException:
        return None


@api_router.post("/auth/session")
async def process_session(request: Request, response: Response, x_session_id: Optional[str] = Header(None)):
    if not x_session_id:
        raise HTTPException(status_code=400, detail="Missing session id")
    async with httpx.AsyncClient(timeout=30) as ac:
        r = await ac.get(
            "https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data",
            headers={"X-Session-ID": x_session_id},
        )
    if r.status_code != 200:
        raise HTTPException(status_code=401, detail="Invalid session id")
    data = r.json()
    email = data["email"]
    existing = await db.users.find_one({"email": email}, {"_id": 0})
    if existing:
        user_id = existing["user_id"]
        await db.users.update_one({"user_id": user_id}, {"$set": {"name": data.get("name"), "picture": data.get("picture")}})
    else:
        user_id = f"user_{uuid.uuid4().hex[:12]}"
        await db.users.insert_one({
            "user_id": user_id,
            "email": email,
            "name": data.get("name"),
            "picture": data.get("picture"),
            "bio": "",
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
        await db.settings.insert_one({
            "user_id": user_id, "theme": "dark", "autoplay": True, "crossfade": False,
            "audioQuality": "high", "saveHistory": True, "personalized": True,
            "notifications": True, "language": "en",
        })
    session_token = data["session_token"]
    expires_at = datetime.now(timezone.utc) + timedelta(days=7)
    await db.user_sessions.insert_one({
        "user_id": user_id,
        "session_token": session_token,
        "expires_at": expires_at.isoformat(),
        "created_at": datetime.now(timezone.utc).isoformat(),
    })
    response.set_cookie(
        key="session_token", value=session_token, httponly=True, secure=True,
        samesite="none", path="/", max_age=7 * 24 * 60 * 60,
    )
    user = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    return {**user, "session_token": session_token}


@api_router.get("/auth/me")
async def auth_me(user=Depends(get_current_user)):
    return user


@api_router.post("/auth/logout")
async def logout(request: Request, response: Response):
    token = request.cookies.get("session_token")
    if token:
        await db.user_sessions.delete_one({"session_token": token})
    response.delete_cookie("session_token", path="/")
    return {"ok": True}


@api_router.put("/profile")
async def update_profile(body: ProfileUpdate, user=Depends(get_current_user)):
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    if updates:
        await db.users.update_one({"user_id": user["user_id"]}, {"$set": updates})
    return await db.users.find_one({"user_id": user["user_id"]}, {"_id": 0})


@api_router.post("/profile/picture")
async def upload_profile_picture(
    file: UploadFile = File(...),
    user=Depends(get_current_user),
):
    uid = user["user_id"]
    ext = (file.filename.rsplit(".", 1)[-1] if "." in file.filename else "jpg").lower()
    cpath = f"{APP_NAME}/avatars/{uid}/{uuid.uuid4().hex[:8]}.{ext}"
    cdata = await file.read()
    put_object(cpath, cdata, MIME_TYPES.get(ext, "image/jpeg"))
    pic_url = f"/api/files/{cpath}"
    await db.users.update_one({"user_id": uid}, {"$set": {"picture": pic_url}})
    return await db.users.find_one({"user_id": uid}, {"_id": 0})


@api_router.get("/geo/location")
async def detect_location(request: Request):
    # Try multiple Geo-IP services
    client_ip = request.client.host if request.client else ""
    is_private_or_local = (
        not client_ip
        or client_ip in ["127.0.0.1", "localhost", "::1"]
        or client_ip.startswith("192.168.")
        or client_ip.startswith("10.")
        or client_ip.startswith("172.")
    )
    if is_private_or_local:
        # Query public IP geo service directly
        apis = [
            "https://ipwho.is/",
            "https://freeipapi.com/api/json",
            "https://api.country.is",
        ]
    else:
        apis = [
            f"https://ipwho.is/{client_ip}",
            f"https://freeipapi.com/api/json/{client_ip}",
        ]

    for endpoint in apis:
        try:
            async with httpx.AsyncClient(timeout=4) as ac:
                r = await ac.get(endpoint)
                if r.status_code == 200:
                    data = r.json()
                    country = data.get("country") or data.get("countryName") or data.get("country_name")
                    country_code = data.get("country_code") or data.get("countryCode")
                    city = data.get("city") or data.get("cityName")
                    if country:
                        return {"country": country, "country_code": country_code, "city": city}
        except Exception:
            continue

    return {"country": "Unknown", "country_code": "", "city": ""}


# ---------------- iTunes Music Catalog ----------------
_feed_cache = {"data": None, "ts": 0}
GENRES = ["Pop", "Hip-Hop", "R&B/Soul", "Rock", "Dance", "Alternative", "K-Pop", "Jazz"]


def normalize_track(t: dict) -> Optional[dict]:
    if not t.get("previewUrl") or not t.get("trackName"):
        return None
    art = t.get("artworkUrl100", "")
    return {
        "id": str(t.get("trackId")),
        "title": t.get("trackName"),
        "artist": t.get("artistName", "Unknown"),
        "album": t.get("collectionName", ""),
        "coverUrl": art.replace("100x100bb", "600x600bb").replace("100x100", "600x600"),
        "audioUrl": t.get("previewUrl"),
        "duration": (t.get("trackTimeMillis") or 0) // 1000,
        "genre": t.get("primaryGenreName", ""),
        "source": "itunes",
        "providerId": str(t.get("trackId") or ""),
        "playbackMode": "resolver",
        "availability": "preview",
        "sourceUrl": t.get("trackViewUrl") or "",
    }


import unicodedata

def clean_search_term(s: str) -> str:
    if not s:
        return ""
    # Normalize unicode accents (e.g. DENȲ -> DENY)
    norm = unicodedata.normalize("NFD", s)
    stripped = "".join(c for c in norm if unicodedata.category(c) != "Mn")
    return stripped.strip()

_search_cache = {}

AUDIOUS_API_URL = "https://api.audius.co/v1"
JAMENDO_API_URL = "https://api.jamendo.com/v3.0"
JAMENDO_CLIENT_ID = (os.environ.get("JAMENDO_CLIENT_ID") or "").strip()
NAVIDROME_URL = (os.environ.get("NAVIDROME_URL") or "").strip().rstrip("/")
NAVIDROME_USERNAME = (os.environ.get("NAVIDROME_USERNAME") or "").strip()
NAVIDROME_PASSWORD = os.environ.get("NAVIDROME_PASSWORD") or ""


def _configured_navidrome_url() -> str:
    if not (NAVIDROME_URL and NAVIDROME_USERNAME and NAVIDROME_PASSWORD):
        return ""
    parsed = urlparse(NAVIDROME_URL)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        logger.warning("NAVIDROME_URL is invalid; Navidrome provider disabled")
        return ""
    return NAVIDROME_URL


def _navidrome_params(extra: Optional[dict] = None) -> dict:
    salt = secrets.token_hex(8)
    token = hashlib.md5(f"{NAVIDROME_PASSWORD}{salt}".encode("utf-8")).hexdigest()
    params = {
        "u": NAVIDROME_USERNAME,
        "t": token,
        "s": salt,
        "v": "1.16.1",
        "c": "AuraVibe",
        "f": "json",
    }
    if extra:
        params.update(extra)
    return params


def normalize_audius_track(track: dict) -> Optional[dict]:
    track_id = str(track.get("id") or "").strip()
    if not track_id or not track.get("title") or not track.get("is_streamable", True):
        return None
    user = track.get("user") or {}
    artwork = track.get("artwork") or {}
    permalink = track.get("permalink") or ""
    return {
        "id": f"audius_{track_id}",
        "providerId": track_id,
        "title": track.get("title"),
        "artist": user.get("name") or user.get("handle") or "Audius artist",
        "album": "Audius",
        "coverUrl": artwork.get("1000x1000") or artwork.get("480x480") or artwork.get("150x150") or "",
        "audioUrl": f"/api/music/audius/{quote(track_id, safe='')}/stream",
        "duration": int(track.get("duration") or 0),
        "genre": track.get("genre") or "Independent",
        "source": "audius",
        "playbackMode": "direct",
        "availability": "full",
        "license": track.get("license") or "Uploader-provided",
        "sourceUrl": f"https://audius.co{permalink}" if permalink.startswith("/") else permalink,
    }


async def audius_search(term: str, limit: int = 25) -> List[dict]:
    try:
        async with httpx.AsyncClient(timeout=10, headers={"User-Agent": "AuraVibe/1.0"}) as ac:
            response = await ac.get(
                f"{AUDIOUS_API_URL}/tracks/search",
                params={"query": clean_search_term(term) or term, "limit": max(1, min(limit, 50))},
            )
            response.raise_for_status()
            tracks = [normalize_audius_track(item) for item in response.json().get("data", [])]
            return [track for track in tracks if track]
    except Exception as exc:
        logger.warning(f"Audius search failed for '{term}': {exc}")
        return []


async def audius_trending(limit: int = 24) -> List[dict]:
    try:
        async with httpx.AsyncClient(timeout=10, headers={"User-Agent": "AuraVibe/1.0"}) as ac:
            response = await ac.get(
                f"{AUDIOUS_API_URL}/tracks/trending",
                params={"limit": max(1, min(limit, 50))},
            )
            response.raise_for_status()
            tracks = [normalize_audius_track(item) for item in response.json().get("data", [])]
            return [track for track in tracks if track]
    except Exception as exc:
        logger.warning(f"Audius trending request failed: {exc}")
        return []


def normalize_jamendo_track(track: dict) -> Optional[dict]:
    track_id = str(track.get("id") or "").strip()
    if not track_id or not track.get("name") or not track.get("audio"):
        return None
    music_info = track.get("musicinfo") or {}
    tags = music_info.get("tags") or {}
    genres = tags.get("genres") or []
    return {
        "id": f"jamendo_{track_id}",
        "providerId": track_id,
        "title": track.get("name"),
        "artist": track.get("artist_name") or "Jamendo artist",
        "album": track.get("album_name") or "Jamendo",
        "coverUrl": track.get("image") or track.get("album_image") or "",
        "audioUrl": f"/api/music/jamendo/{quote(track_id, safe='')}/stream",
        "duration": int(track.get("duration") or 0),
        "genre": genres[0] if genres else "Independent",
        "source": "jamendo",
        "playbackMode": "direct",
        "availability": "full",
        "license": track.get("license_ccurl") or "Creative Commons",
        "sourceUrl": track.get("shareurl") or "",
    }


async def jamendo_search(term: str, limit: int = 20) -> List[dict]:
    if not JAMENDO_CLIENT_ID:
        return []
    try:
        params = {
            "client_id": JAMENDO_CLIENT_ID,
            "format": "json",
            "limit": max(1, min(limit, 50)),
            "search": clean_search_term(term) or term,
            "include": "musicinfo",
        }
        async with httpx.AsyncClient(timeout=10, headers={"User-Agent": "AuraVibe/1.0"}) as ac:
            response = await ac.get(f"{JAMENDO_API_URL}/tracks/", params=params)
            response.raise_for_status()
            tracks = [normalize_jamendo_track(item) for item in response.json().get("results", [])]
            return [track for track in tracks if track]
    except Exception as exc:
        logger.warning(f"Jamendo search failed for '{term}': {exc}")
        return []


def normalize_navidrome_song(song: dict) -> Optional[dict]:
    song_id = str(song.get("id") or "").strip()
    if not song_id or not song.get("title"):
        return None
    encoded_id = quote(song_id, safe="")
    cover_id = quote(str(song.get("coverArt") or song_id), safe="")
    return {
        "id": f"navidrome_{song_id}",
        "providerId": song_id,
        "title": song.get("title"),
        "artist": song.get("artist") or "Unknown",
        "album": song.get("album") or "",
        "coverUrl": f"/api/music/navidrome/{cover_id}/cover",
        "audioUrl": f"/api/music/navidrome/{encoded_id}/stream",
        "duration": int(song.get("duration") or 0),
        "genre": song.get("genre") or "Personal library",
        "source": "navidrome",
        "playbackMode": "direct",
        "availability": "full",
        "license": "Personal library",
        "sourceUrl": "",
    }


async def navidrome_search(term: str, limit: int = 25) -> List[dict]:
    base_url = _configured_navidrome_url()
    if not base_url:
        return []
    try:
        params = _navidrome_params({
            "query": clean_search_term(term) or term,
            "songCount": max(1, min(limit, 100)),
            "albumCount": 0,
            "artistCount": 0,
        })
        async with httpx.AsyncClient(timeout=10) as ac:
            response = await ac.get(f"{base_url}/rest/search3.view", params=params)
            response.raise_for_status()
            root = response.json().get("subsonic-response", {})
            songs = (root.get("searchResult3") or {}).get("song") or []
            tracks = [normalize_navidrome_song(item) for item in songs]
            return [track for track in tracks if track]
    except Exception as exc:
        logger.warning(f"Navidrome search failed for '{term}': {exc}")
        return []


async def navidrome_random(limit: int = 20) -> List[dict]:
    base_url = _configured_navidrome_url()
    if not base_url:
        return []
    try:
        params = _navidrome_params({"size": max(1, min(limit, 100))})
        async with httpx.AsyncClient(timeout=10) as ac:
            response = await ac.get(f"{base_url}/rest/getRandomSongs.view", params=params)
            response.raise_for_status()
            root = response.json().get("subsonic-response", {})
            songs = (root.get("randomSongs") or {}).get("song") or []
            tracks = [normalize_navidrome_song(item) for item in songs]
            return [track for track in tracks if track]
    except Exception as exc:
        logger.warning(f"Navidrome random request failed: {exc}")
        return []


def merge_catalog_tracks(primary: List[dict], *full_sources: List[dict], limit: int = 50) -> List[dict]:
    """Keep mainstream metadata prominent while surfacing a full track every third row."""
    full_pool = [track for source in full_sources for track in source]
    merged, seen = [], set()

    def add(track: Optional[dict]):
        if not track:
            return
        key = (track.get("source"), str(track.get("providerId") or track.get("id")))
        if key not in seen:
            seen.add(key)
            merged.append(track)

    primary_index = full_index = 0
    while len(merged) < limit and (primary_index < len(primary) or full_index < len(full_pool)):
        for _ in range(2):
            if primary_index < len(primary):
                add(primary[primary_index])
                primary_index += 1
        if full_index < len(full_pool):
            add(full_pool[full_index])
            full_index += 1
    return merged[:limit]

def normalize_deezer_track(t: dict) -> Optional[dict]:
    if not t.get("preview") or not t.get("title"):
        return None
    cover = t.get("album", {}).get("cover_xl") or t.get("album", {}).get("cover_big") or t.get("album", {}).get("cover_medium") or ""
    return {
        "id": f"dz_{t.get('id')}",
        "title": t.get("title_short") or t.get("title"),
        "artist": t.get("artist", {}).get("name", "Unknown"),
        "album": t.get("album", {}).get("title", ""),
        "coverUrl": cover,
        "audioUrl": t.get("preview"),
        "duration": t.get("duration", 0),
        "genre": "Pop",
        "source": "deezer",
        "providerId": str(t.get("id") or ""),
        "playbackMode": "resolver",
        "availability": "preview",
        "sourceUrl": t.get("link") or "",
    }


async def deezer_search(term: str, limit: int = 50) -> List[dict]:
    try:
        async with httpx.AsyncClient(timeout=10) as ac:
            r = await ac.get("https://api.deezer.com/search", params={"q": term, "limit": limit})
            if r.status_code == 200:
                data = r.json().get("data", [])
                tracks = [normalize_deezer_track(t) for t in data]
                return [t for t in tracks if t is not None]
    except Exception as e:
        logger.warning(f"Deezer search error for '{term}': {e}")
    return []


async def itunes_search(term: str, limit: int = 50, entity: str = "song"):
    clean_term = clean_search_term(term) or term
    try:
        async with httpx.AsyncClient(timeout=8, headers={"User-Agent": "AuraVibe/1.0"}) as ac:
            r = await ac.get(
                "https://itunes.apple.com/search",
                params={"term": clean_term, "country": "PH", "media": "music", "entity": entity, "limit": limit},
            )
            if r.status_code == 200:
                results = r.json().get("results", [])
                tracks = [normalize_track(t) for t in results]
                valid = [t for t in tracks if t is not None]
                if valid:
                    return valid[:limit]
    except Exception as e:
        logger.warning(f"iTunes search failed for '{term}': {e}")

    # Fallback to Deezer when iTunes is unavailable / rate-limited
    return await deezer_search(term, limit)


@api_router.get("/music/search")
async def music_search(q: str = Query(...), limit: int = 50):
    clean_q = q.strip()
    if not clean_q:
        return {"songs": [], "artists": [], "albums": [], "providers": {}}

    safe_limit = max(1, min(limit, 100))
    cache_key = f"{clean_q.lower()}|{safe_limit}"
    if cache_key in _search_cache:
        return _search_cache[cache_key]

    # Fetch independent providers concurrently so one slow integration cannot block
    # the others. Jamendo and Navidrome simply return no rows until configured.
    results = await asyncio.gather(
        itunes_search(clean_q, limit=safe_limit, entity="song"),
        audius_search(clean_q, limit=min(safe_limit, 30)),
        jamendo_search(clean_q, limit=min(safe_limit, 25)),
        navidrome_search(clean_q, limit=min(safe_limit, 30)),
        return_exceptions=True,
    )
    provider_tracks = [result if isinstance(result, list) else [] for result in results]
    catalog, audius_tracks, jamendo_tracks, navidrome_tracks = provider_tracks
    songs = merge_catalog_tracks(
        catalog,
        navidrome_tracks,
        audius_tracks,
        jamendo_tracks,
        limit=safe_limit,
    )
    
    seen_artists, artists = set(), []
    seen_albums, albums = set(), []

    # 1. Populate artists from songs with real high-def album art
    for s in songs:
        aname = s.get("artist")
        if aname and aname.lower() not in seen_artists:
            seen_artists.add(aname.lower())
            cover = s.get("coverUrl", "")
            artists.append({
                "name": aname,
                "coverUrl": cover,
                "image": cover,
                "picture": cover,
                "genre": s.get("genre", "Music"),
            })

    # 2. Populate albums
    for s in songs:
        album_name = s.get("album")
        if album_name and album_name.lower() not in seen_albums:
            seen_albums.add(album_name.lower())
            albums.append({
                "name": album_name,
                "title": album_name,
                "artist": s.get("artist"),
                "coverUrl": s.get("coverUrl"),
                "genre": s.get("genre", "Music"),
            })

    result = {
        "songs": songs,
        "artists": artists[:24],
        "albums": albums[:24],
        "providers": {
            "catalog": len(catalog),
            "audius": len(audius_tracks),
            "jamendo": len(jamendo_tracks),
            "navidrome": len(navidrome_tracks),
        },
    }
    if len(_search_cache) > 200:
        _search_cache.clear()
    _search_cache[cache_key] = result
    return result


@api_router.get("/music/genre/{genre}")
async def music_genre(genre: str, limit: int = 40):
    result = await music_search(genre, limit=limit)
    return {"genre": genre, "songs": result["songs"], "providers": result.get("providers", {})}


@api_router.get("/music/providers")
async def music_providers():
    """Expose capabilities without returning provider credentials."""
    return {
        "audius": {"configured": True, "fullTracks": True, "requiresAccount": False},
        "uploads": {"configured": True, "fullTracks": True, "requiresAccount": True},
        "jamendo": {"configured": bool(JAMENDO_CLIENT_ID), "fullTracks": True, "requiresAccount": False},
        "navidrome": {"configured": bool(_configured_navidrome_url()), "fullTracks": True, "requiresAccount": True},
        "itunes": {"configured": True, "fullTracks": False, "requiresAccount": False},
        "youtube": {"configured": True, "fullTracks": True, "requiresAccount": False, "embedRestrictionsApply": True},
    }


# Pre-resolved category covers cache
_category_cache = {"data": None, "ts": 0}

BROWSE_CATEGORIES = [
    "Apple Music Radio", "Pop", "Original Pilipino Music", "Alternative", "Hip-Hop/Rap",
    "R&B", "Rock", "Film, TV & Stage", "Charts", "Sing",
    "Spatial Audio", "Apple Music Live", "Love", "Party", "Chill & Acoustic",
    "EDM & Dance", "K-Pop", "Indie Hits", "Jazz & Blues", "Workout & Energy",
    "Country", "Latin", "Classical", "Reggae & Dancehall", "Metal",
    "Anime & Soundtrack", "Gospel & Christian", "Acoustic Covers", "Lo-Fi & Study", "Throwback Hits",
]


def _pick_best_cover(category_name: str, tracks: list) -> tuple:
    """Pick the track whose genre best matches the category. Returns (coverUrl, artist)."""
    if not tracks:
        return None, None
    cat_lower = category_name.lower()
    # Try to find a track whose genre matches the category name
    for t in tracks:
        genre = (t.get("genre") or "").lower()
        if cat_lower in genre or genre in cat_lower:
            return t.get("coverUrl"), t.get("artist")
    # Fallback: just use the first track
    return tracks[0].get("coverUrl"), tracks[0].get("artist")


@api_router.get("/music/categories")
async def music_categories():
    """Return all browse categories with auto-resolved cover images (cached 1 hour)."""
    now = time.time()
    if _category_cache["data"] and now - _category_cache["ts"] < 3600:
        return _category_cache["data"]

    # Fetch more results per category so we can pick the most genre-accurate one
    results = await asyncio.gather(
        *[itunes_search(cat, limit=50) for cat in BROWSE_CATEGORIES],
        return_exceptions=True,
    )

    categories = []
    for cat_name, res in zip(BROWSE_CATEGORIES, results):
        tracks = res if isinstance(res, list) else []
        cover_url, top_artist = _pick_best_cover(cat_name, tracks)
        categories.append({
            "name": cat_name,
            "coverUrl": cover_url,
            "topArtist": top_artist,
        })

        # Pre-warm the search cache so clicking a category is instant
        if tracks:
            cache_key = cat_name.lower()
            if cache_key not in _search_cache:
                seen_artists, artists = set(), []
                seen_albums, albums = set(), []
                for s in tracks:
                    aname = s.get("artist")
                    if aname and aname.lower() not in seen_artists:
                        seen_artists.add(aname.lower())
                        cover = s.get("coverUrl", "")
                        artists.append({"name": aname, "coverUrl": cover, "image": cover, "picture": cover, "genre": s.get("genre", "Music")})
                    album_name = s.get("album")
                    if album_name and album_name.lower() not in seen_albums:
                        seen_albums.add(album_name.lower())
                        albums.append({"name": album_name, "title": album_name, "artist": s.get("artist"), "coverUrl": s.get("coverUrl"), "genre": s.get("genre", "Music")})
                _search_cache[cache_key] = {"songs": tracks, "artists": artists[:24], "albums": albums[:24]}

    _category_cache["data"] = categories
    _category_cache["ts"] = now
    logger.info(f"Category covers resolved: {sum(1 for c in categories if c['coverUrl'])}/{len(categories)}")
    return categories


@api_router.get("/music/feed")
async def music_feed():
    now = time.time()
    if _feed_cache["data"] and now - _feed_cache["ts"] < 1800:
        return _feed_cache["data"]
    results = await asyncio.gather(
        *[itunes_search(g, limit=14) for g in GENRES],
        audius_trending(limit=24),
        jamendo_search("popular", limit=16),
        navidrome_random(limit=16),
        return_exceptions=True,
    )
    genre_results = [result if isinstance(result, list) else [] for result in results[:len(GENRES)]]
    genre_songs = dict(zip(GENRES, genre_results))
    audius_tracks = results[len(GENRES)] if isinstance(results[len(GENRES)], list) else []
    jamendo_tracks = results[len(GENRES) + 1] if isinstance(results[len(GENRES) + 1], list) else []
    navidrome_tracks = results[len(GENRES) + 2] if isinstance(results[len(GENRES) + 2], list) else []
    full_tracks = [*navidrome_tracks, *audius_tracks, *jamendo_tracks]
    mixes = []
    for g in GENRES:
        s = genre_songs[g]
        if s:
            mixes.append({
                "id": f"mix_{g.lower().replace('/', '_').replace(' ', '_')}",
                "title": f"{g} Mix",
                "description": f"Your daily dose of {g}",
                "cover": s[0]["coverUrl"],
                "songs": s,
            })
    if full_tracks:
        mixes.insert(0, {
            "id": "mix_full_tracks",
            "title": "Full Tracks Mix",
            "description": "Direct full-length tracks from your available providers",
            "cover": full_tracks[0].get("coverUrl", ""),
            "songs": full_tracks[:20],
        })
    popular, recommended, new_releases = [], [], []
    for g in GENRES:
        s = genre_songs[g]
        popular += s[0:2]
        recommended += s[4:6]
        new_releases += s[8:10]
    _feed_cache["data"] = {
        "mixes": mixes,
        "popular": merge_catalog_tracks(popular, full_tracks[:10], limit=16),
        "recommended": merge_catalog_tracks(recommended, full_tracks[10:20], limit=16),
        "new_releases": merge_catalog_tracks(new_releases, full_tracks[20:], limit=16),
    }
    _feed_cache["ts"] = now
    return _feed_cache["data"]


# ---------------- Browse Categories ----------------
_categories_cache = {"data": None, "ts": 0}

CATEGORY_DEFS = [
    {"name": "Apple Music Radio", "color": "from-rose-600 via-red-600 to-amber-600"},
    {"name": "Pop", "color": "from-pink-500 via-rose-500 to-purple-600"},
    {"name": "Original Pilipino Music", "color": "from-amber-500 via-orange-600 to-red-600"},
    {"name": "Alternative", "color": "from-emerald-600 via-teal-600 to-cyan-700"},
    {"name": "Hip-Hop/Rap", "color": "from-orange-600 via-red-700 to-rose-900"},
    {"name": "R&B", "color": "from-purple-600 via-indigo-700 to-blue-800"},
    {"name": "Rock", "color": "from-red-700 via-stone-800 to-zinc-900"},
    {"name": "Film, TV & Stage", "color": "from-blue-600 via-indigo-800 to-violet-950"},
    {"name": "Charts", "color": "from-cyan-600 via-blue-700 to-indigo-800"},
    {"name": "Sing", "color": "from-yellow-500 via-amber-600 to-red-600"},
    {"name": "Spatial Audio", "color": "from-slate-700 via-zinc-800 to-stone-900"},
    {"name": "Apple Music Live", "color": "from-violet-600 via-purple-700 to-fuchsia-800"},
    {"name": "Love", "color": "from-rose-500 via-pink-600 to-red-700"},
    {"name": "Party", "color": "from-fuchsia-600 via-pink-600 to-orange-500"},
    {"name": "Chill & Acoustic", "color": "from-teal-600 via-emerald-700 to-green-800"},
    {"name": "EDM & Dance", "color": "from-cyan-500 via-blue-600 to-purple-700"},
    {"name": "K-Pop", "color": "from-pink-600 via-fuchsia-600 to-purple-700"},
    {"name": "Indie Hits", "color": "from-amber-600 via-yellow-600 to-lime-700"},
    {"name": "Jazz & Blues", "color": "from-amber-800 via-orange-900 to-zinc-900"},
    {"name": "Workout & Energy", "color": "from-red-600 via-orange-600 to-amber-700"},
]


_top_artists_cache = {"data": None, "ts": 0}

@api_router.get("/music/top-artists")
async def get_top_artists(limit: int = 250):
    now = time.time()
    if _top_artists_cache["data"] and now - _top_artists_cache["ts"] < 1800:
        return _top_artists_cache["data"]

    categories_to_fetch = [
        "Pop", "Hip-Hop", "R&B", "Rock", "Original Pilipino Music", "K-Pop",
        "Dance", "Alternative", "Indie", "Charts", "Top Hits", "Acoustic"
    ]
    results = await asyncio.gather(*[itunes_search(cat, limit=40) for cat in categories_to_fetch])
    
    artist_map = {}
    for songs in results:
        for s in songs:
            aname = s.get("artist")
            if not aname or aname.lower() == "unknown":
                continue
            key = aname.lower().strip()
            if key not in artist_map:
                artist_map[key] = {
                    "name": aname,
                    "coverUrl": s.get("coverUrl", ""),
                    "genre": s.get("genre", "Music"),
                    "sampleSong": s,
                    "songs": [s],
                    "count": 1,
                }
            else:
                artist_map[key]["count"] += 1
                if not artist_map[key]["coverUrl"] and s.get("coverUrl"):
                    artist_map[key]["coverUrl"] = s.get("coverUrl")
                if len(artist_map[key]["songs"]) < 5:
                    artist_map[key]["songs"].append(s)

    sorted_artists = sorted(artist_map.values(), key=lambda a: a["count"], reverse=True)
    
    formatted = []
    for idx, art in enumerate(sorted_artists[:limit]):
        base_listeners = max(10, 85 - idx * 0.25)
        listeners = f"{(base_listeners + art['count'] * 4.5):.1f}M listeners"
        formatted.append({
            "name": art["name"],
            "coverUrl": art["coverUrl"],
            "genre": art["genre"],
            "listeners": listeners,
            "rank": idx + 1,
            "songs": art["songs"],
        })

    _top_artists_cache["data"] = formatted
    _top_artists_cache["ts"] = now
    return formatted


# ---------------- Favorites ----------------
@api_router.get("/favorites")
async def get_favorites(user=Depends(get_current_user)):
    docs = await db.favorites.find({"user_id": user["user_id"]}, {"_id": 0}).sort("added_at", -1).to_list(1000)
    return [d["song"] for d in docs]


@api_router.post("/favorites/toggle")
async def toggle_favorite(song: Song, user=Depends(get_current_user)):
    existing = await db.favorites.find_one({"user_id": user["user_id"], "song.id": song.id})
    if existing:
        await db.favorites.delete_one({"user_id": user["user_id"], "song.id": song.id})
        return {"liked": False}
    await db.favorites.insert_one({
        "user_id": user["user_id"], "song": song.model_dump(),
        "added_at": datetime.now(timezone.utc).isoformat(),
    })
    return {"liked": True}


# ---------------- Playlists ----------------
@api_router.get("/playlists")
async def get_playlists(user=Depends(get_current_user)):
    docs = await db.playlists.find({"user_id": user["user_id"]}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return docs


@api_router.post("/playlists")
async def create_playlist(body: PlaylistCreate, user=Depends(get_current_user)):
    doc = {
        "id": str(uuid.uuid4()),
        "user_id": user["user_id"],
        "name": body.name,
        "description": body.description,
        "songs": [],
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.playlists.insert_one(doc)
    doc.pop("_id", None)
    return doc


@api_router.get("/playlists/{pid}")
async def get_playlist(pid: str, user=Depends(get_current_user)):
    doc = await db.playlists.find_one({"id": pid, "user_id": user["user_id"]}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Playlist not found")
    return doc


@api_router.put("/playlists/{pid}")
async def update_playlist(pid: str, body: PlaylistUpdate, user=Depends(get_current_user)):
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    res = await db.playlists.update_one({"id": pid, "user_id": user["user_id"]}, {"$set": updates})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Playlist not found")
    return await db.playlists.find_one({"id": pid}, {"_id": 0})


@api_router.delete("/playlists/{pid}")
async def delete_playlist(pid: str, user=Depends(get_current_user)):
    await db.playlists.delete_one({"id": pid, "user_id": user["user_id"]})
    return {"ok": True}


@api_router.post("/playlists/{pid}/songs")
@api_router.post("/playlists/{pid}/tracks")
async def add_song_to_playlist(pid: str, song: Song, user=Depends(get_current_user)):
    doc = await db.playlists.find_one({"id": pid, "user_id": user["user_id"]}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Playlist not found")
    if any(s["id"] == song.id for s in doc["songs"]):
        return doc
    await db.playlists.update_one({"id": pid, "user_id": user["user_id"]}, {"$push": {"songs": song.model_dump()}})
    return await db.playlists.find_one({"id": pid, "user_id": user["user_id"]}, {"_id": 0})


@api_router.delete("/playlists/{pid}/songs/{song_id}")
@api_router.delete("/playlists/{pid}/tracks/{song_id}")
async def remove_song_from_playlist(pid: str, song_id: str, user=Depends(get_current_user)):
    doc = await db.playlists.find_one({"id": pid, "user_id": user["user_id"]}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Playlist not found")
    songs = [s for s in doc["songs"] if s["id"] != song_id]
    await db.playlists.update_one({"id": pid, "user_id": user["user_id"]}, {"$set": {"songs": songs}})
    return await db.playlists.find_one({"id": pid, "user_id": user["user_id"]}, {"_id": 0})


@api_router.put("/playlists/{pid}/reorder")
async def reorder_playlist(pid: str, body: ReorderBody, user=Depends(get_current_user)):
    doc = await db.playlists.find_one({"id": pid, "user_id": user["user_id"]}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Playlist not found")
    lookup = {s["id"]: s for s in doc["songs"]}
    songs = [lookup[i] for i in body.order if i in lookup]
    await db.playlists.update_one({"id": pid, "user_id": user["user_id"]}, {"$set": {"songs": songs}})
    return await db.playlists.find_one({"id": pid, "user_id": user["user_id"]}, {"_id": 0})


# ---------------- History ----------------
@api_router.get("/history")
async def get_history(user=Depends(get_current_user)):
    docs = await db.history.find({"user_id": user["user_id"]}, {"_id": 0}).sort("played_at", -1).to_list(200)
    return docs


@api_router.post("/history")
async def add_history(song: Song, user=Depends(get_current_user)):
    settings = await db.settings.find_one({"user_id": user["user_id"]}, {"_id": 0})
    if settings and settings.get("saveHistory") is False:
        return {"ok": False}
    entry = {
        "id": str(uuid.uuid4()),
        "user_id": user["user_id"],
        "song": song.model_dump(),
        "played_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.history.insert_one(entry)
    entry.pop("_id", None)
    return entry


@api_router.delete("/history/{entry_id}")
async def delete_history(entry_id: str, user=Depends(get_current_user)):
    await db.history.delete_one({"id": entry_id, "user_id": user["user_id"]})
    return {"ok": True}


@api_router.delete("/history")
async def clear_history(user=Depends(get_current_user)):
    await db.history.delete_many({"user_id": user["user_id"]})
    return {"ok": True}


@api_router.get("/stats")
async def get_stats(user=Depends(get_current_user)):
    total_plays = await db.history.count_documents({"user_id": user["user_id"]})
    favs = await db.favorites.count_documents({"user_id": user["user_id"]})
    pls = await db.playlists.count_documents({"user_id": user["user_id"]})
    docs = await db.history.find({"user_id": user["user_id"]}, {"_id": 0}).to_list(1000)
    artist_counts = {}
    for d in docs:
        a = d["song"].get("artist", "Unknown")
        artist_counts[a] = artist_counts.get(a, 0) + 1
    top_artists = sorted(artist_counts.items(), key=lambda x: -x[1])[:5]
    return {
        "total_plays": total_plays,
        "favorites": favs,
        "playlists": pls,
        "top_artists": [{"name": n, "count": c} for n, c in top_artists],
    }


# ---------------- Settings ----------------
@api_router.get("/settings")
async def get_settings(user=Depends(get_current_user)):
    s = await db.settings.find_one({"user_id": user["user_id"]}, {"_id": 0})
    if not s:
        s = {"user_id": user["user_id"], "theme": "dark", "autoplay": True, "crossfade": False,
             "audioQuality": "high", "saveHistory": True, "personalized": True,
             "notifications": True, "language": "en"}
        await db.settings.insert_one(dict(s))
    return s


@api_router.put("/settings")
async def update_settings(body: SettingsBody, user=Depends(get_current_user)):
    updates = {k: v for k, v in body.model_dump().items() if v is not None}
    await db.settings.update_one({"user_id": user["user_id"]}, {"$set": updates}, upsert=True)
    return await db.settings.find_one({"user_id": user["user_id"]}, {"_id": 0})


# ---------------- Uploads ----------------
@api_router.post("/upload")
async def upload_song(
    audio: UploadFile = File(...),
    cover: Optional[UploadFile] = File(None),
    title: str = Form(...),
    artist: str = Form(...),
    album: str = Form(""),
    genre: str = Form(""),
    lyrics: str = Form(""),
    user=Depends(get_current_user),
):
    uid = user["user_id"]
    aext = (audio.filename.rsplit(".", 1)[-1] if "." in audio.filename else "mp3").lower()
    apath = f"{APP_NAME}/uploads/{uid}/{uuid.uuid4()}.{aext}"
    adata = await audio.read()
    put_object(apath, adata, MIME_TYPES.get(aext, "audio/mpeg"))
    cover_path = ""
    if cover is not None:
        cext = (cover.filename.rsplit(".", 1)[-1] if "." in cover.filename else "jpg").lower()
        cpath = f"{APP_NAME}/covers/{uid}/{uuid.uuid4()}.{cext}"
        cdata = await cover.read()
        put_object(cpath, cdata, MIME_TYPES.get(cext, "image/jpeg"))
        cover_path = cpath
    song_id = f"upload_{uuid.uuid4().hex[:12]}"
    doc = {
        "id": song_id,
        "user_id": uid,
        "title": title,
        "artist": artist,
        "album": album,
        "genre": genre,
        "lyrics": lyrics[:200000],
        "audio_path": apath,
        "cover_path": cover_path,
        "audioUrl": f"/api/files/{apath}",
        "coverUrl": f"/api/files/{cover_path}" if cover_path else "",
        "duration": 0,
        "source": "upload",
        "providerId": song_id,
        "playbackMode": "direct",
        "availability": "full",
        "license": "User-provided",
        "is_deleted": False,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.uploads.insert_one(dict(doc))
    doc.pop("_id", None)
    return doc


@api_router.get("/uploads")
async def list_uploads(user=Depends(get_current_user)):
    docs = await db.uploads.find({"user_id": user["user_id"], "is_deleted": False}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return [{
        "id": d["id"], "title": d["title"], "artist": d["artist"], "album": d.get("album", ""),
        "genre": d.get("genre", ""), "coverUrl": d.get("coverUrl", ""), "audioUrl": d["audioUrl"],
        "duration": d.get("duration", 0), "source": "upload", "providerId": d["id"],
        "playbackMode": "direct", "availability": "full", "lyrics": d.get("lyrics", ""),
    } for d in docs]


@api_router.delete("/uploads/{song_id}")
async def delete_upload(song_id: str, user=Depends(get_current_user)):
    await db.uploads.update_one({"id": song_id, "user_id": user["user_id"]}, {"$set": {"is_deleted": True}})
    return {"ok": True}


@api_router.get("/files/{path:path}")
async def serve_file(path: str, request: Request, auth: Optional[str] = Query(None)):
    token = request.cookies.get("session_token") or auth
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    session = await db.user_sessions.find_one({"session_token": token})
    if not session:
        raise HTTPException(status_code=401, detail="Invalid session")
    try:
        data, content_type = get_object(path)
    except Exception:
        raise HTTPException(status_code=404, detail="File not found")
    return StarletteResponse(content=data, media_type=content_type, headers={"Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600"})


async def proxy_remote_media(
    request: Request,
    url: str,
    params: Optional[dict] = None,
    cache_control: str = "public, max-age=300",
):
    """Stream trusted provider media through AuraVibe with byte-range support."""
    headers = {"User-Agent": "AuraVibe/1.0"}
    if request.headers.get("range"):
        headers["Range"] = request.headers["range"]
    remote = httpx.AsyncClient(follow_redirects=True, timeout=httpx.Timeout(15, read=None))
    try:
        upstream = await remote.send(
            remote.build_request("GET", url, params=params, headers=headers),
            stream=True,
        )
    except Exception as exc:
        await remote.aclose()
        logger.warning(f"Provider media connection failed: {exc}")
        raise HTTPException(status_code=502, detail="Media provider unavailable")
    if upstream.status_code not in {200, 206}:
        status = upstream.status_code
        await upstream.aclose()
        await remote.aclose()
        raise HTTPException(status_code=502, detail=f"Media provider returned {status}")

    async def body():
        try:
            async for chunk in upstream.aiter_bytes(64 * 1024):
                yield chunk
        finally:
            await upstream.aclose()
            await remote.aclose()

    response_headers = {"Cache-Control": cache_control}
    for key in ("content-length", "content-range", "accept-ranges", "etag", "last-modified"):
        if upstream.headers.get(key):
            response_headers[key.title()] = upstream.headers[key]
    response_headers.setdefault("Accept-Ranges", "bytes")
    return StreamingResponse(
        body(),
        status_code=upstream.status_code,
        media_type=upstream.headers.get("content-type", "application/octet-stream").split(";", 1)[0],
        headers=response_headers,
    )


@api_router.get("/music/audius/{track_id}/stream")
async def stream_audius_track(track_id: str, request: Request):
    if not re.fullmatch(r"[A-Za-z0-9_-]{2,80}", track_id):
        raise HTTPException(status_code=400, detail="Invalid Audius track id")
    return await proxy_remote_media(request, f"{AUDIOUS_API_URL}/tracks/{track_id}/stream")


@api_router.get("/music/jamendo/{track_id}/stream")
async def stream_jamendo_track(track_id: str, request: Request):
    if not JAMENDO_CLIENT_ID:
        raise HTTPException(status_code=503, detail="Jamendo is not configured")
    if not re.fullmatch(r"\d{1,30}", track_id):
        raise HTTPException(status_code=400, detail="Invalid Jamendo track id")
    try:
        async with httpx.AsyncClient(timeout=10) as ac:
            response = await ac.get(
                f"{JAMENDO_API_URL}/tracks/",
                params={"client_id": JAMENDO_CLIENT_ID, "format": "json", "id": track_id},
            )
            response.raise_for_status()
            tracks = response.json().get("results", [])
            audio_url = tracks[0].get("audio") if tracks else ""
    except Exception as exc:
        logger.warning(f"Jamendo stream resolution failed for {track_id}: {exc}")
        raise HTTPException(status_code=502, detail="Jamendo track unavailable")
    if not audio_url or urlparse(audio_url).scheme not in {"http", "https"}:
        raise HTTPException(status_code=404, detail="Jamendo track unavailable")
    return await proxy_remote_media(request, audio_url)


@api_router.get("/music/navidrome/{item_id}/stream")
async def stream_navidrome_track(item_id: str, request: Request):
    base_url = _configured_navidrome_url()
    if not base_url:
        raise HTTPException(status_code=503, detail="Navidrome is not configured")
    if not item_id or len(item_id) > 300 or any(ord(char) < 32 for char in item_id):
        raise HTTPException(status_code=400, detail="Invalid Navidrome item id")
    params = _navidrome_params({"id": item_id})
    return await proxy_remote_media(
        request,
        f"{base_url}/rest/stream.view",
        params=params,
        cache_control="private, max-age=300",
    )


@api_router.get("/music/navidrome/{cover_id}/cover")
async def serve_navidrome_cover(cover_id: str, request: Request):
    base_url = _configured_navidrome_url()
    if not base_url:
        raise HTTPException(status_code=503, detail="Navidrome is not configured")
    if not cover_id or len(cover_id) > 300 or any(ord(char) < 32 for char in cover_id):
        raise HTTPException(status_code=400, detail="Invalid Navidrome cover id")
    params = _navidrome_params({"id": cover_id, "size": 1000})
    return await proxy_remote_media(
        request,
        f"{base_url}/rest/getCoverArt.view",
        params=params,
        cache_control="private, max-age=3600",
    )


_yt_cache = {}


def parse_yt_search_results(html: str) -> List[dict]:
    """Parse ytInitialData from YouTube search page to extract videoId, duration, title, and channel name."""
    idx = html.find("ytInitialData = ")
    videos = []
    if idx != -1:
        end = html.find(";</script>", idx)
        try:
            data = json.loads(html[idx + len("ytInitialData = "):end])
            contents = data.get("contents", {}).get("twoColumnSearchResultsRenderer", {}).get("primaryContents", {}).get("sectionListRenderer", {}).get("contents", [])
            for sec in contents:
                items = sec.get("itemSectionRenderer", {}).get("contents", [])
                for it in items:
                    v = it.get("videoRenderer")
                    if v:
                        vid = v.get("videoId")
                        title = v.get("title", {}).get("runs", [{}])[0].get("text", "")
                        channel = v.get("ownerText", {}).get("runs", [{}])[0].get("text", "")
                        dur_text = v.get("lengthText", {}).get("simpleText", "")
                        parts = dur_text.split(":")
                        dur_sec = 0
                        if len(parts) == 2:
                            dur_sec = int(parts[0]) * 60 + int(parts[1])
                        elif len(parts) == 3:
                            dur_sec = int(parts[0]) * 3600 + int(parts[1]) * 60 + int(parts[2])
                        videos.append({"id": vid, "title": title, "channel": channel, "duration": dur_sec})
        except Exception:
            pass
    return videos


@api_router.get("/music/youtube")
async def resolve_youtube(title: str = Query(...), artist: str = Query(...), duration: int = 0, refresh: bool = False):
    key = f"{artist}|{title}".lower().strip()
    if not refresh and key in _yt_cache:
        return {"ids": _yt_cache[key]}
    
    clean_t = re.sub(r"\s*[\(\[].*?[\)\]]", "", title).strip() or title
    clean_t = clean_t.rstrip(".!?,-\"'")
    clean_a = re.sub(r"\s*(&|feat\.?|ft\.?|with|,|x).*$", "", artist, flags=re.IGNORECASE).strip() or artist

    queries = [
        f"{clean_a} {clean_t} Official Audio",
        f"{clean_a} {clean_t} Lyrics",
        f"{clean_a} {clean_t} Lyric Video",
        f"{artist} {clean_t} Topic",
        f"{clean_a} {clean_t} Official Music Video",
        f"{artist} - {clean_t}",
        f"{clean_a} {clean_t}",
    ]
    
    collected_videos = []
    seen_ids = set()
    video_pattern = re.compile(r'"videoId":"([0-9A-Za-z_-]{11})"')

    async with httpx.AsyncClient(timeout=7, follow_redirects=True) as ac:
        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            "Accept-Language": "en-US,en;q=0.9",
        }
        cookies = {"CONSENT": "YES+1"}

        for q in queries:
            try:
                r = await ac.get(
                    "https://www.youtube.com/results",
                    params={"search_query": q, "sp": "EgIQAQ==", "hl": "en", "gl": "US"},
                    headers=headers,
                    cookies=cookies,
                )
                if r.status_code == 200:
                    parsed = parse_yt_search_results(r.text)
                    if parsed:
                        for item in parsed:
                            vid = item.get("id")
                            if vid and vid not in seen_ids and not vid.startswith("shorts"):
                                seen_ids.add(vid)
                                collected_videos.append(item)
                    else:
                        # Fallback to regex pattern if ytInitialData failed
                        raw_ids = video_pattern.findall(r.text)
                        for vid in raw_ids:
                            if vid not in seen_ids and not vid.startswith("shorts"):
                                seen_ids.add(vid)
                                collected_videos.append({"id": vid, "title": "", "channel": "", "duration": 0})
            except Exception:
                pass

            if len(collected_videos) >= 15:
                break

        # Fallback for rare/niche artists: search without video filter restriction
        if not collected_videos:
            try:
                r = await ac.get(
                    "https://www.youtube.com/results",
                    params={"search_query": f"{clean_a} {clean_t}", "hl": "en", "gl": "US"},
                    headers=headers,
                    cookies=cookies,
                )
                if r.status_code == 200:
                    parsed = parse_yt_search_results(r.text)
                    for item in parsed:
                        vid = item.get("id")
                        if vid and vid not in seen_ids and not vid.startswith("shorts"):
                            seen_ids.add(vid)
                            collected_videos.append(item)
            except Exception:
                pass

    if collected_videos:
        clean_a_tokens = [tok for tok in re.split(r"[\s\-_]+", clean_a.lower()) if len(tok) > 1]
        clean_t_tokens = [tok for tok in re.split(r"[\s\-_]+", clean_t.lower()) if len(tok) > 1]

        def score_video(v):
            v_title = v.get("title", "").lower()
            v_chan = v.get("channel", "").lower()
            v_dur = v.get("duration", 0)
            score = 0
            normalized_artist = re.sub(r"[^a-z0-9]", "", clean_a.lower())
            normalized_channel = re.sub(r"[^a-z0-9]", "", v_chan)

            # 1. Match artist tokens in title or channel
            a_matches = sum(1 for tok in clean_a_tokens if (tok in v_title or tok in v_chan))
            if clean_a_tokens:
                if a_matches == len(clean_a_tokens):
                    score += 50
                elif a_matches > 0:
                    score += 20
                else:
                    score -= 75  # Penalize if neither title nor channel matches artist

            # Prefer the artist's own channel, VEVO, and auto-generated Topic
            # uploads. These normally carry the mastered release audio, while
            # third-party lyric reposts can be noticeably quieter or altered.
            if normalized_artist and normalized_artist in normalized_channel:
                score += 70
            if "vevo" in normalized_channel:
                score += 60
            if "- topic" in v_chan or v_chan.endswith(" topic"):
                score += 55

            # 2. Match title tokens
            t_matches = sum(1 for tok in clean_t_tokens if tok in v_title)
            if clean_t_tokens:
                if t_matches == len(clean_t_tokens):
                    score += 45
                elif t_matches > 0:
                    score += 20
                else:
                    score -= 75

            # 3. Penalize covers, reactions, tutorials, instrumental, karaoke, remixes
            if any(kw in v_title for kw in ["cover", "female cover", "male cover", "parody", "reaction", "karaoke", "instrumental", "remix", "sped up", "slowed", "reverb", "tutorial", "dance cover", "choreography"]):
                score -= 150

            # 4. Penalize compilations, playlists, full albums
            if any(kw in v_title for kw in ["playlist", "full album", "mashup", "medley", "compilation", "all songs", "greatest hits"]):
                score -= 150

            # 5. Penalize live performances with non-standard arrangements
            if any(kw in v_title for kw in ["live in", "live performance", "wish 107.5", "concert", "debate", "tour"]):
                score -= 90

            # 6. Duration alignment: heavily reward exact studio duration match to ensure audio intro matches lyrics timing
            if duration > 0 and v_dur > 0:
                diff = abs(v_dur - duration)
                if diff <= 2:
                    score += 100
                elif diff <= 6:
                    score += 65
                elif diff <= 12:
                    score += 35
                elif diff <= 25:
                    score += 15
                elif diff > 25:
                    score -= 50

            # 7. Prefer mastered official audio; third-party lyric videos remain fallbacks.
            if "official audio" in v_title or " audio" in v_title:
                score += 45
            if "lyrics" in v_title or "lyric video" in v_title or "lyric" in v_title:
                score += 15
            if any(kw in v_title for kw in ["official music video", "official video", "music video", " mv"]):
                score += 30
            if "topic" in v_title or "- topic" in v_chan:
                score += 20

            return score

        collected_videos.sort(key=score_video, reverse=True)
        # Only include candidates with positive scores to prevent wrong versions from playing
        # on mobile when higher-ranked official videos are embed-restricted.
        # A negative score means the video likely doesn't match the requested song properly
        # (wrong artist, wrong title, cover, remix, compilation, or wildly different duration).
        qualified = [v for v in collected_videos if score_video(v) >= 0]
        final_ids = [v["id"] for v in qualified[:12]]
    else:
        final_ids = []

    if final_ids:
        _yt_cache[key] = final_ids
    return {"ids": final_ids}

# Lyrics cache in-memory (can be replaced with MongoDB for persistence)
_lyrics_cache = {}

async def parse_synced_lyrics(synced_raw: str) -> List[dict]:
    """Parse LRC format synced lyrics into structured data, filtering out junk markers."""
    synced = []
    # Patterns for junk like '...', '♪♪♪', '[instrumental]', etc.
    junk_pattern = re.compile(r"^(\.{2,}|\u266a+|\u266b+|intro|outro|instrumental|solo|\(.*?\)|\[.*?\])$", re.IGNORECASE)
    
    for line in synced_raw.split("\n"):
        # Match [MM:SS.MS] or [MM:SS] format
        m = re.match(r"\[(\d+):(\d+)(?:\.(\d+))?\]\s*(.*)", line.strip())
        if m:
            mins, secs, frac, text = m.groups()
            t = int(mins) * 60 + int(secs) + (float(f"0.{frac}") if frac else 0.0)
            cleaned = text.strip()
            # Skip empty lines or pure noise/dots lines
            if cleaned and not junk_pattern.match(cleaned):
                # Clean stray dots at end if any (e.g. 'Intro...')
                cleaned = re.sub(r"\.{2,}$", "", cleaned).strip()
                if cleaned:
                    synced.append({"t": round(t, 2), "text": cleaned})
    return synced

async def fetch_from_lrclib(title: str, artist: str, duration: int = 0) -> Optional[dict]:
    """Fetch lyrics from lrclib.net with smart matching by direct verified record, duration, and synced lyrics."""
    try:
        async with httpx.AsyncClient(timeout=10, headers={"User-Agent": "AuraVibe/1.0"}) as ac:
            clean_title = re.sub(r"\s*[\(\[].*?[\)\]]", "", title).strip() or title
            clean_artist = re.sub(r"\s*(&|feat\.?|ft\.?|with|,|x).*$", "", artist, flags=re.IGNORECASE).strip() or artist

            # 1. First priority: Direct verified match via /api/get (clean artist & full artist)
            direct_attempts = [
                {"artist_name": artist.strip(), "track_name": title.strip()},
                {"artist_name": clean_artist, "track_name": clean_title},
            ]
            for p in direct_attempts:
                if not p["artist_name"] or not p["track_name"]:
                    continue
                get_params = dict(p)
                if duration:
                    get_params["duration"] = duration
                try:
                    r = await ac.get("https://lrclib.net/api/get", params=get_params)
                    if r.status_code == 200:
                        res = r.json()
                        if res and res.get("syncedLyrics"):
                            return res
                except Exception:
                    pass

            # 2. Search query fallback when direct match fails or lacks synced lyrics
            search_queries = [
                f"{title} {artist}",
                f"{clean_title} {clean_artist}",
                clean_title,
            ]
            
            all_candidates = []
            for q in search_queries:
                try:
                    r = await ac.get("https://lrclib.net/api/search", params={"q": q})
                    if r.status_code == 200:
                        results = r.json()
                        if isinstance(results, list):
                            for item in results:
                                if item and item not in all_candidates:
                                    all_candidates.append(item)
                except Exception:
                    pass
                if len(all_candidates) >= 6:
                    break
            
            # Prioritize candidates with synced lyrics
            synced_candidates = [c for c in all_candidates if c.get("syncedLyrics")]
            
            if synced_candidates:
                def candidate_score(c):
                    c_dur = float(c.get("duration") or 0)
                    c_artist = (c.get("artistName") or "").lower()
                    c_track = (c.get("trackName") or "").lower()
                    score = 0

                    # Match duration
                    if duration > 0 and c_dur > 0:
                        diff = abs(c_dur - duration)
                        if diff <= 3:
                            score += 40
                        elif diff <= 10:
                            score += 20
                        elif diff > 30:
                            score -= 30

                    # Prefer track name and artist alignment
                    if clean_title.lower() in c_track:
                        score += 20
                    if clean_artist.lower() in c_artist:
                        score += 20

                    return score
                
                synced_candidates.sort(key=candidate_score, reverse=True)
                return synced_candidates[0]
            
            if all_candidates:
                return all_candidates[0]
    except Exception as e:
        logger.debug(f"lrclib.net fetch failed for '{title}' by '{artist}': {e}")
    return None

async def fetch_from_fallback(title: str, artist: str) -> Optional[dict]:
    """Try fallback providers when primary source fails.
    
    Returns structured data with plainLyrics if synced not available.
    """
    # Could integrate Genius, AZLyrics, or other providers here
    # For now, return a generic message that encourages user to contribute
    return None


async def fetch_from_navidrome_lyrics(song_id: str, title: str, artist: str) -> Optional[dict]:
    base_url = _configured_navidrome_url()
    if not base_url or not song_id:
        return None
    try:
        async with httpx.AsyncClient(timeout=10) as ac:
            response = await ac.get(
                f"{base_url}/rest/getLyricsBySongId.view",
                params=_navidrome_params({"id": song_id}),
            )
            if response.status_code == 200:
                root = response.json().get("subsonic-response", {})
                blocks = (root.get("lyricsList") or {}).get("structuredLyrics") or []
                if isinstance(blocks, dict):
                    blocks = [blocks]
                for block in blocks:
                    lines = block.get("line") or []
                    synced_lines, plain_lines = [], []
                    for line in lines:
                        value = str(line.get("value") or "").strip()
                        if not value:
                            continue
                        plain_lines.append(value)
                        start_ms = line.get("start")
                        if start_ms is not None:
                            seconds = max(0, int(start_ms)) / 1000
                            mins = int(seconds // 60)
                            secs = seconds - mins * 60
                            synced_lines.append(f"[{mins:02d}:{secs:05.2f}] {value}")
                    if synced_lines or plain_lines:
                        return {
                            "syncedLyrics": "\n".join(synced_lines),
                            "plainLyrics": "\n".join(plain_lines),
                            "source": "navidrome",
                        }

            # Older Subsonic servers expose only artist/title plain lyrics.
            legacy = await ac.get(
                f"{base_url}/rest/getLyrics.view",
                params=_navidrome_params({"artist": artist, "title": title}),
            )
            if legacy.status_code == 200:
                root = legacy.json().get("subsonic-response", {})
                value = root.get("lyrics") or ""
                if isinstance(value, dict):
                    value = value.get("value") or value.get("lyrics") or ""
                if value:
                    return {"plainLyrics": str(value), "syncedLyrics": "", "source": "navidrome"}
    except Exception as exc:
        logger.debug(f"Navidrome lyrics failed for '{title}' by '{artist}': {exc}")
    return None

def build_fallback_lyrics(title: str, artist: str) -> dict:
    return {
        "found": False,
        "synced": [],
        "plain": "",
        "source": "none",
    }


@api_router.get("/lyrics")
async def get_lyrics(
    title: str = Query(...),
    artist: str = Query(...),
    duration: int = 0,
    refresh: bool = False,
    source: str = "",
    source_id: str = "",
    user=Depends(optional_user),
):
    """Get song lyrics with caching and fallback providers.
    
    Returns:
    - found: bool (true if any lyrics found)
    - synced: List[{t: float, text: str}] (time-synced lyrics)
    - plain: str (plain text lyrics if synced unavailable)
    - source: str (which provider returned the lyrics)
    """
    # Normalize cache key
    owner_key = user.get("user_id", "") if source == "upload" and user else "public"
    cache_key = f"{owner_key}|{source.lower().strip()}|{source_id}|{artist.lower().strip()}|{title.lower().strip()}"
    
    # Check in-memory cache first (unless refresh is True)
    if not refresh and cache_key in _lyrics_cache:
        cached = _lyrics_cache[cache_key]
        logger.debug(f"Lyrics cache hit for '{title}' by '{artist}'")
        return {**cached, "cached": True}
    
    data = None
    if source == "upload" and source_id and user:
        upload = await db.uploads.find_one(
            {"id": source_id, "user_id": user["user_id"], "is_deleted": False},
            {"_id": 0, "lyrics": 1},
        )
        provided = (upload or {}).get("lyrics", "").strip()
        if provided:
            data = {
                "syncedLyrics": provided if re.search(r"^\[\d+:\d+", provided, flags=re.MULTILINE) else "",
                "plainLyrics": re.sub(r"^\[\d+:\d+(?:\.\d+)?\]\s*", "", provided, flags=re.MULTILINE),
                "source": "upload",
            }
    elif source == "navidrome" and source_id:
        data = await fetch_from_navidrome_lyrics(source_id, title, artist)

    # LRCLIB remains the licensed metadata fallback for every catalog source.
    if not data:
        data = await fetch_from_lrclib(title, artist, duration)
    
    # Fallback to other providers if needed
    if not data:
        data = await fetch_from_fallback(title, artist)
    
    # Parse response
    synced = []
    plain = ""
    source = "unknown"
    
    if data:
        synced_raw = data.get("syncedLyrics") or ""
        plain = data.get("plainLyrics") or ""
        source = data.get("source", "lrclib")
        
        if synced_raw:
            synced = await parse_synced_lyrics(synced_raw)
        
        logger.info(f"Found lyrics for '{title}' by '{artist}' (source: {source}, synced: {len(synced)} lines)")
    else:
        logger.info(f"No lyrics found for '{title}' by '{artist}', using fallback")
        data = build_fallback_lyrics(title, artist)
        synced = data["synced"]
        plain = data["plain"]
        source = data["source"]
    
    if not (synced or plain):
        fallback = build_fallback_lyrics(title, artist)
        synced = fallback["synced"]
        plain = fallback["plain"]
        source = fallback["source"]
    
    target_dur = (data.get("duration") if data else 0) or duration or 0
    
    result = {
        "found": bool(synced or plain),
        "synced": synced,
        "plain": plain,
        "targetDuration": target_dur,
        "source": source,
        "cached": False,
    }
    
    # Cache result for future requests (TTL can be added later with MongoDB)
    _lyrics_cache[cache_key] = {
        "found": result["found"],
        "synced": result["synced"],
        "plain": result["plain"],
        "targetDuration": result["targetDuration"],
        "source": result["source"],
    }
    
    return result

@api_router.get("/lyrics/stats")
async def lyrics_cache_stats():
    """Return lyrics cache statistics for monitoring."""
    total_cached = len(_lyrics_cache)
    found_count = sum(1 for v in _lyrics_cache.values() if v.get("found"))
    return {
        "total_cached": total_cached,
        "with_lyrics": found_count,
        "without_lyrics": total_cached - found_count,
        "cache_hit_rate": f"{(found_count / max(total_cached, 1) * 100):.1f}%" if total_cached > 0 else "N/A",
    }

@api_router.post("/lyrics/cache-clear")
async def clear_lyrics_cache(user=Depends(get_current_user)):
    """Clear lyrics cache (requires authentication)."""
    global _lyrics_cache
    old_size = len(_lyrics_cache)
    _lyrics_cache.clear()
    logger.info(f"Lyrics cache cleared by {user['user_id']} (cleared {old_size} entries)")
    return {"cleared": old_size}


# ---------------- Dynamic Translation (Google Translate) ----------------
from deep_translator import GoogleTranslator

# English strings are the single source of truth — everything auto-translates from here
ENGLISH_STRINGS = {
    "nav_home": "Home", "nav_search": "Search", "nav_library": "Library",
    "library_recently_played": "Recently Played", "library_favorites": "Favorites",
    "library_playlists": "Playlists", "library_uploads": "Uploads",
    "library_songs": "Songs", "library_albums": "Albums", "library_artists": "Artists",
    "library_new_playlist": "New Playlist", "library_upload": "Upload",
    "library_empty": "Your library is empty",
    "library_empty_desc": "Save songs, albums, and playlists to build your collection.",
    "settings_title": "Settings", "settings_appearance": "Appearance", "settings_playback": "Playback",
    "settings_account": "Account", "settings_privacy": "Privacy", "settings_application": "Application",
    "theme_label": "Theme", "theme_light": "Light", "theme_dark": "Dark", "theme_system": "System",
    "autoplay_title": "Autoplay", "autoplay_desc": "Automatically play the next song when the current one ends",
    "crossfade_title": "Crossfade", "crossfade_desc": "Smoothly blend between songs",
    "quality_title": "Audio Quality", "quality_desc": "Higher quality uses more data",
    "profile_settings": "Profile Settings", "profile_settings_desc": "Edit your name, bio and avatar",
    "sign_out": "Sign Out", "sign_out_desc": "Sign out of your account on this device",
    "sign_in": "Sign In",
    "history_title": "Save Listening History", "history_desc": "Keep a record of songs you play",
    "recommendations_title": "Personalized Recommendations",
    "recommendations_desc": "Use your activity to tailor suggestions",
    "notifications_title": "Notifications", "notifications_desc": "New releases and recommendations",
    "language_title": "Language", "language_desc": "Choose your preferred display language",
    "help_title": "Help", "help_desc": "Get answers to common questions", "help_button": "Open Guide",
    "feedback_title": "Send Feedback", "feedback_desc": "Tell us what you think",
    "about_title": "About", "about_desc": "Music — Stream, discover and feel the rhythm", "about_button": "View Details",
    "browse_categories": "Browse Categories", "recently_searched": "Recently Searched", "clear": "Clear",
    "select_a_song": "Select a song", "now_playing": "Now Playing", "lyrics": "Lyrics", "queue": "Queue",
    "welcome": "Welcome", "good_morning": "Good morning", "good_afternoon": "Good afternoon",
    "good_evening": "Good evening", "jump_back_in": "Jump Back In", "featured_mix": "Featured Mix",
    "play_all": "Play All", "shuffle": "Shuffle",
    "play_now": "Play Now", "browse_all": "Browse All",
    "recently_played": "Recently Played", "made_for_you": "Made For You",
    "mixes_subtitle": "Mixes tailored to your taste",
    "popular_right_now": "Popular Right Now", "recommended": "Recommended",
    "fresh_finds": "Fresh Finds", "featured_artist": "FEATURED ARTIST",
    "top_artists": "Top Artists", "genres": "Genres",
}

# In-memory cache: { "fil": { "nav_home": "Tahanan", ... }, "es": { ... } }
_translation_cache: dict[str, dict[str, str]] = {}


def _translate_all(target_lang: str) -> dict[str, str]:
    """Translate all English strings to target_lang using Google Translate, with caching."""
    if target_lang == "en":
        return ENGLISH_STRINGS

    if target_lang in _translation_cache:
        return _translation_cache[target_lang]

    try:
        # Map special language codes
        lang_map = {"fil": "tl"}  # Google uses 'tl' for Filipino/Tagalog
        google_lang = lang_map.get(target_lang, target_lang)

        translator = GoogleTranslator(source="en", target=google_lang)

        # Batch translate: join all values with a separator, translate once, split back
        keys = list(ENGLISH_STRINGS.keys())
        values = list(ENGLISH_STRINGS.values())
        separator = " ||| "
        combined = separator.join(values)

        translated_combined = translator.translate(combined)
        translated_values = [v.strip() for v in translated_combined.split("|||")]

        # If split count matches, map back; otherwise fall back to one-by-one
        if len(translated_values) == len(keys):
            result = dict(zip(keys, translated_values))
        else:
            logger.warning(f"Batch split mismatch for '{target_lang}', translating one-by-one")
            result = {}
            for key, value in ENGLISH_STRINGS.items():
                try:
                    result[key] = translator.translate(value)
                except Exception:
                    result[key] = value

        _translation_cache[target_lang] = result
        logger.info(f"Translated {len(result)} strings to '{target_lang}' (cached)")
        return result
    except Exception as e:
        logger.error(f"Translation to '{target_lang}' failed: {e}")
        return ENGLISH_STRINGS


@api_router.get("/translations")
async def get_translations(lang: str = Query("en")):
    lang_code = lang.lower().strip()
    translations = _translate_all(lang_code)
    return {
        "lang": lang_code,
        "translations": translations,
    }


@api_router.get("/languages")
async def get_available_languages():
    """Return curated list of supported languages."""
    return [
        {"code": "en", "name": "English", "native": "English"},
        {"code": "fil", "name": "Filipino", "native": "Filipino"},
        {"code": "es", "name": "Spanish", "native": "Español"},
        {"code": "fr", "name": "French", "native": "Français"},
        {"code": "ja", "name": "Japanese", "native": "日本語"},
    ]

@api_router.get("/")
async def root():
    return {"message": "AuraVibe API"}


app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def startup():
    try:
        init_storage()
        logger.info("Storage initialized")
    except Exception as e:
        logger.error(f"Storage init failed: {e}")

    # Pre-cache translations for all supported languages so switching is instant
    for lang in ["fil", "es", "fr", "ja"]:
        try:
            _translate_all(lang)
            logger.info(f"Pre-cached translations for '{lang}'")
        except Exception as e:
            logger.warning(f"Failed to pre-cache '{lang}': {e}")


@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
