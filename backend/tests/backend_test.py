"""Backend API tests for AuraVibe (music streaming)"""
import os
import io
import uuid
import time
from pathlib import Path
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL")
if not BASE_URL:
    frontend_env = Path(__file__).resolve().parent.parent.parent / "frontend" / ".env"
    if frontend_env.exists():
        with open(frontend_env) as f:
            for line in f:
                if line.startswith("REACT_APP_BACKEND_URL="):
                    BASE_URL = line.split("=", 1)[1].strip()
if not BASE_URL:
    BASE_URL = "http://localhost:5000"
BASE_URL = BASE_URL.rstrip("/")
API = f"{BASE_URL}/api"
TOKEN = "testtoken_demo_123456"


@pytest.fixture(scope="session")
def client():
    # Dynamically seed temporary test user & session for the duration of this worker's test run
    from pymongo import MongoClient
    from datetime import datetime, timezone, timedelta
    mongo_client = MongoClient("mongodb://localhost:27017")
    db = mongo_client["test_database"]
    test_uid = f"user_testdemo_{uuid.uuid4().hex[:8]}"
    test_token = f"testtoken_{uuid.uuid4().hex[:12]}"
    
    db.users.insert_one({
        "user_id": test_uid,
        "email": f"{test_uid}@auravibe.app",
        "name": "Demo Test User",
        "picture": "",
        "created_at": datetime.now(timezone.utc).isoformat(),
    })
    db.user_sessions.insert_one({
        "user_id": test_uid,
        "session_token": test_token,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "expires_at": (datetime.now(timezone.utc) + timedelta(days=365)).isoformat(),
    })
    
    s = requests.Session()
    s.headers.update({"Authorization": f"Bearer {test_token}"})
    yield s
    
    # Teardown: purge worker test user after session completion
    db.users.delete_many({"user_id": test_uid})
    db.user_sessions.delete_many({"session_token": test_token})
    mongo_client.close()


@pytest.fixture(scope="session")
def anon():
    return requests.Session()


# ---------- Auth ----------
class TestAuth:
    def test_me_authenticated(self, client):
        r = client.get(f"{API}/auth/me")
        assert r.status_code == 200
        data = r.json()
        assert data["user_id"].startswith("user_testdemo")
        assert "email" in data

    def test_me_unauthenticated(self, anon):
        r = anon.get(f"{API}/auth/me")
        assert r.status_code == 401


# ---------- Music catalog ----------
class TestMusic:
    def test_provider_capabilities(self, anon):
        r = anon.get(f"{API}/music/providers")
        assert r.status_code == 200
        providers = r.json()
        assert providers["audius"]["configured"] is True
        assert providers["audius"]["fullTracks"] is True
        assert providers["uploads"]["fullTracks"] is True

    def test_feed(self, anon):
        r = anon.get(f"{API}/music/feed")
        assert r.status_code == 200
        d = r.json()
        assert "mixes" in d and "popular" in d and "recommended" in d
        assert len(d["popular"]) > 0
        s = d["popular"][0]
        for k in ["id", "title", "artist", "coverUrl", "audioUrl"]:
            assert k in s

    def test_search(self, anon):
        r = anon.get(f"{API}/music/search", params={"q": "coldplay"})
        assert r.status_code == 200
        d = r.json()
        assert isinstance(d["songs"], list) and len(d["songs"]) > 0
        assert any("coldplay" in s["artist"].lower() for s in d["songs"])

    def test_search_empty(self, anon):
        r = anon.get(f"{API}/music/search", params={"q": ""})
        assert r.status_code == 200
        assert r.json()["songs"] == []

    def test_youtube_resolve(self, anon):
        # CRITICAL: verifies the "full-length" fix wiring
        r = anon.get(f"{API}/music/youtube", params={"title": "Yellow", "artist": "Coldplay"})
        assert r.status_code == 200
        ids = r.json().get("ids", [])
        assert isinstance(ids, list)
        assert len(ids) > 0, "YouTube resolver returned no ids - full-length playback fix broken"
        for vid in ids:
            assert isinstance(vid, str) and len(vid) == 11

    def test_lyrics(self, anon):
        r = anon.get(f"{API}/lyrics", params={"title": "Yellow", "artist": "Coldplay"})
        assert r.status_code == 200
        d = r.json()
        assert "synced" in d and "plain" in d
        # Coldplay Yellow should typically be found on lrclib
        # not asserting found=True to avoid flakiness on external service


# ---------- Favorites ----------
_sample_song = {
    "id": f"TEST_song_{uuid.uuid4().hex[:8]}",
    "title": "Test Track",
    "artist": "Test Artist",
    "album": "Test Album",
    "coverUrl": "",
    "audioUrl": "",
    "duration": 200,
    "genre": "Pop",
    "source": "itunes",
}


class TestFavorites:
    def test_favorite_toggle_flow(self, client):
        # like
        r = client.post(f"{API}/favorites/toggle", json=_sample_song)
        assert r.status_code == 200
        assert r.json()["liked"] is True
        # verify
        r = client.get(f"{API}/favorites")
        assert r.status_code == 200
        assert any(s["id"] == _sample_song["id"] for s in r.json())
        # unlike
        r = client.post(f"{API}/favorites/toggle", json=_sample_song)
        assert r.json()["liked"] is False
        r = client.get(f"{API}/favorites")
        assert not any(s["id"] == _sample_song["id"] for s in r.json())

    def test_favorites_unauth(self, anon):
        assert anon.get(f"{API}/favorites").status_code == 401


# ---------- Playlists ----------
class TestPlaylists:
    def test_playlist_crud(self, client):
        name = f"TEST_pl_{uuid.uuid4().hex[:6]}"
        r = client.post(f"{API}/playlists", json={"name": name, "description": "d"})
        assert r.status_code == 200
        pid = r.json()["id"]
        # get
        r = client.get(f"{API}/playlists/{pid}")
        assert r.status_code == 200 and r.json()["name"] == name
        # add song
        r = client.post(f"{API}/playlists/{pid}/songs", json=_sample_song)
        assert r.status_code == 200
        assert len(r.json()["songs"]) == 1
        # rename
        r = client.put(f"{API}/playlists/{pid}", json={"name": name + "_r"})
        assert r.json()["name"] == name + "_r"
        # remove song
        r = client.delete(f"{API}/playlists/{pid}/songs/{_sample_song['id']}")
        assert r.status_code == 200 and len(r.json()["songs"]) == 0
        # delete
        assert client.delete(f"{API}/playlists/{pid}").status_code == 200
        assert client.get(f"{API}/playlists/{pid}").status_code == 404


# ---------- History ----------
class TestHistory:
    def test_history_flow(self, client):
        r = client.post(f"{API}/history", json=_sample_song)
        assert r.status_code == 200
        eid = r.json().get("id")
        assert eid
        r = client.get(f"{API}/history")
        assert r.status_code == 200
        assert any(e.get("id") == eid for e in r.json())
        assert client.delete(f"{API}/history/{eid}").status_code == 200


# ---------- Settings ----------
class TestSettings:
    def test_settings_get_update(self, client):
        r = client.get(f"{API}/settings")
        assert r.status_code == 200
        orig_theme = r.json().get("theme", "dark")
        target = "light" if orig_theme != "light" else "dark"
        r = client.put(f"{API}/settings", json={"theme": target})
        assert r.status_code == 200 and r.json()["theme"] == target
        # restore
        client.put(f"{API}/settings", json={"theme": orig_theme})


# ---------- Stats ----------
class TestStats:
    def test_stats(self, client):
        r = client.get(f"{API}/stats")
        assert r.status_code == 200
        d = r.json()
        for k in ["total_plays", "favorites", "playlists", "top_artists"]:
            assert k in d


# ---------- Uploads ----------
class TestUploads:
    def test_list_uploads(self, client):
        r = client.get(f"{API}/uploads")
        assert r.status_code == 200
        assert isinstance(r.json(), list)

    def test_upload_song(self, client):
        # small silent-ish mp3 header - object storage should accept bytes
        fake_audio = b"ID3\x03\x00\x00\x00\x00\x00\x00" + b"\x00" * 2048
        files = {"audio": ("test.mp3", io.BytesIO(fake_audio), "audio/mpeg")}
        data = {
            "title": f"TEST_up_{uuid.uuid4().hex[:6]}",
            "artist": "TEST_Artist",
            "lyrics": "[00:01.00] Test lyric line",
        }
        r = client.post(f"{API}/upload", files=files, data=data)
        assert r.status_code == 200, r.text
        doc = r.json()
        assert doc["source"] == "upload"
        assert doc["playbackMode"] == "direct"
        assert doc["audioUrl"].startswith("/api/files/")
        lyrics = client.get(f"{API}/lyrics", params={
            "title": doc["title"],
            "artist": doc["artist"],
            "source": "upload",
            "source_id": doc["id"],
        })
        assert lyrics.status_code == 200
        assert lyrics.json()["synced"][0]["text"] == "Test lyric line"
        # cleanup
        client.delete(f"{API}/uploads/{doc['id']}")


# ---------- Profile ----------
class TestProfile:
    def test_profile_update(self, client):
        r = client.get(f"{API}/auth/me")
        orig_bio = r.json().get("bio", "")
        r = client.put(f"{API}/profile", json={"bio": "TEST bio " + uuid.uuid4().hex[:6]})
        assert r.status_code == 200
        client.put(f"{API}/profile", json={"bio": orig_bio})
