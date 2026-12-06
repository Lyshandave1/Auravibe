import httpx

artists = [
    "Adie",
    "Janine Berdin",
    "Adie & Janine Berdin",
    "Bruno Mars",
    "Billie Eilish",
    "Daniel Caesar",
    "The Weeknd",
    "juan karlos",
    "Taylor Swift",
    "Nirvana"
]

print("="*80)
print(f"{'Artist Name':<25} | {'Song Count':<10} | {'Top Sample Tracks'}")
print("="*80)

for a in artists:
    try:
        # Simulate the queries logic used in ArtistProfile.js
        queries = [a]
        if "&" in a or "," in a or "feat" in a.lower():
            import re
            parts = [p.strip() for p in re.split(r"&|,|\bfeat\.?\b|\bft\.?\b", a, flags=re.IGNORECASE) if len(p.strip()) > 1]
            for p in parts:
                if p not in queries:
                    queries.append(p)
        
        seen_songs = {}
        for q in queries:
            r = httpx.get(f"http://localhost:5000/api/music/search", params={"q": q, "limit": 50}, timeout=15)
            for s in r.json().get("songs", []):
                if s["id"] not in seen_songs:
                    seen_songs[s["id"]] = s

        songs = list(seen_songs.values())
        sample_titles = [s["title"] for s in songs[:4]]
        print(f"{a:<25} | {len(songs):<10} | {', '.join(sample_titles)}")
    except Exception as e:
        print(f"{a:<25} | ERROR: {e}")

print("="*80)
