"""Fetch real vertical short videos via SearchAPI.io (YouTube Shorts) + yt-dlp,
replace dummy_vid_001..200.mp4 and dummy_vid_thumb_001..200.jpg, and update
feed_posts captions and post_media durations/dimensions in PostgreSQL.

Run: python backend/scripts/fetch_real_shorts.py
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from main import MEDIA_DIR, UPLOADS_DIR, connect_db  # noqa: E402

VIDEOS_DIR = MEDIA_DIR / "videos"
API_KEY = "9fioiENjjT3d4HB3JgghaTQs"
TARGET_COUNT = 200

QUERIES = [
    "funny memes shorts",
    "comedy skit shorts",
    "travel aesthetic reels shorts",
    "street food india shorts",
    "tech desk setup shorts",
    "fitness calisthenics shorts",
    "cute pets funny cat dog shorts",
    "music guitar beat shorts",
    "gaming clutch clips shorts",
    "art drawing timelapse shorts",
    "cinematography photography shorts",
    "relatable daily life shorts",
]


def fetch_short_candidates() -> list[dict]:
    seen_links: set[str] = set()
    candidates: list[dict] = []
    for q in QUERIES:
        if len(candidates) >= TARGET_COUNT + 40:
            break
        try:
            params = urllib.parse.urlencode({
                "engine": "youtube",
                "q": q,
                "api_key": API_KEY,
            })
            req = urllib.request.Request(
                f"https://www.searchapi.io/api/v1/search?{params}",
                headers={"User-Agent": "Mozilla/5.0"},
            )
            with urllib.request.urlopen(req, timeout=20) as resp:
                data = json.loads(resp.read().decode())
            for blk in data.get("shorts", []):
                for item in blk.get("items", []):
                    link = str(item.get("link") or "").strip()
                    title = str(item.get("title") or "").strip()
                    if not link or link in seen_links:
                        continue
                    seen_links.add(link)
                    candidates.append({"link": link, "title": title})
            print(f"  Query '{q}': total candidates={len(candidates)}")
        except Exception as exc:
            print(f"  Query '{q}' failed: {exc}")
    return candidates


def download_and_process(slot_idx: int, cand: dict) -> tuple[int, bool, dict]:
    vid_path = VIDEOS_DIR / f"dummy_vid_{slot_idx:03d}.mp4"
    tmp_path = VIDEOS_DIR / f"_tmp_real_{slot_idx:03d}.mp4"
    thumb_path = UPLOADS_DIR / f"dummy_vid_thumb_{slot_idx:03d}.jpg"
    tmp_path.unlink(missing_ok=True)

    # Download <=720p H.264 + AAC mp4, capped at 60s
    cmd = [
        "yt-dlp", "-q", "--no-warnings", "--no-playlist",
        "-f", "bv[height<=720][vcodec^=avc1]+ba[acodec^=mp4a]/b[ext=mp4][height<=720]/b[height<=720]",
        "--merge-output-format", "mp4",
        "--download-sections", "*0-60",
        "-o", str(tmp_path),
        cand["link"],
    ]
    try:
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=75)
        if res.returncode != 0 or not tmp_path.exists() or tmp_path.stat().st_size < 15000:
            tmp_path.unlink(missing_ok=True)
            return slot_idx, False, {}

        # Remux/faststart for instant Android ExoPlayer playback
        fast_cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(tmp_path),
            "-t", "60",
            "-c:v", "copy", "-c:a", "copy",
            "-movflags", "+faststart",
            str(vid_path),
        ]
        f_res = subprocess.run(fast_cmd, capture_output=True, text=True, timeout=30)
        if f_res.returncode != 0 or not vid_path.exists() or vid_path.stat().st_size < 15000:
            # Fallback transcode if stream copy fails
            subprocess.run([
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(tmp_path), "-t", "60",
                "-vf", "scale='min(540,iw)':-2",
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "26",
                "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "64k",
                "-movflags", "+faststart", str(vid_path),
            ], capture_output=True, text=True, timeout=60)
        tmp_path.unlink(missing_ok=True)

        if not vid_path.exists() or vid_path.stat().st_size < 15000:
            return slot_idx, False, {}

        # Extract real JPEG thumbnail at t=1s (or 0.2s)
        subprocess.run([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-ss", "1", "-i", str(vid_path),
            "-frames:v", "1", "-q:v", "3",
            str(thumb_path),
        ], capture_output=True, text=True, timeout=15)
        if not thumb_path.exists() or thumb_path.stat().st_size < 1000:
            subprocess.run([
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-ss", "0.1", "-i", str(vid_path),
                "-frames:v", "1", "-q:v", "3",
                str(thumb_path),
            ], capture_output=True, text=True, timeout=15)

        # Probe real duration & dimensions
        probe = subprocess.check_output([
            "ffprobe", "-v", "error",
            "-show_entries", "format=duration",
            "-show_entries", "stream=width,height",
            "-of", "json", str(vid_path),
        ], text=True, timeout=15)
        pdata = json.loads(probe)
        dur = float(pdata.get("format", {}).get("duration") or 15.0)
        vstream = next((s for s in pdata.get("streams", []) if s.get("width")), {})
        w = int(vstream.get("width") or 480)
        h = int(vstream.get("height") or 854)

        return slot_idx, True, {
            "caption": cand["title"][:180] if cand["title"] else f"Short clip #{slot_idx}",
            "duration": round(dur, 2),
            "width": w,
            "height": h,
        }
    except Exception:
        tmp_path.unlink(missing_ok=True)
        return slot_idx, False, {}


def main() -> None:
    t0 = time.time()
    print("[1/3] Fetching real Shorts links from SearchAPI.io...")
    candidates = fetch_short_candidates()
    if not candidates:
        raise SystemExit("No candidates found!")

    print(f"[2/3] Downloading & processing up to {TARGET_COUNT} real Shorts from {len(candidates)} candidates...")
    results: dict[int, dict] = {}
    cand_iter = iter(candidates)

    def next_cand():
        try:
            return next(cand_iter)
        except StopIteration:
            return None

    # Fill slots 1..TARGET_COUNT; if a candidate fails, try the next candidate
    pending_slots = list(range(1, TARGET_COUNT + 1))
    with ThreadPoolExecutor(max_workers=6) as ex:
        while pending_slots:
            batch_slots = pending_slots[:]
            pending_slots = []
            futs = {}
            for s in batch_slots:
                c = next_cand()
                if not c:
                    break
                futs[ex.submit(download_and_process, s, c)] = s
            if not futs:
                break
            for fut in as_completed(futs):
                s_idx, ok, meta = fut.result()
                if ok:
                    results[s_idx] = meta
                    if len(results) % 20 == 0 or len(results) == TARGET_COUNT:
                        print(f"      Downloaded {len(results)}/{TARGET_COUNT} real Shorts ({time.time() - t0:.1f}s)")
                else:
                    pending_slots.append(s_idx)

    # If fewer than 200 unique downloads succeeded, cycle real downloaded files to remaining slots
    good_slots = sorted(results.keys())
    if good_slots and len(good_slots) < TARGET_COUNT:
        import shutil
        for s in range(1, TARGET_COUNT + 1):
            if s not in results:
                src_s = good_slots[(s - 1) % len(good_slots)]
                shutil.copy2(VIDEOS_DIR / f"dummy_vid_{src_s:03d}.mp4", VIDEOS_DIR / f"dummy_vid_{s:03d}.mp4")
                shutil.copy2(UPLOADS_DIR / f"dummy_vid_thumb_{src_s:03d}.jpg", UPLOADS_DIR / f"dummy_vid_thumb_{s:03d}.jpg")
                results[s] = dict(results[src_s])

    print(f"[3/3] Updating {len(results)} video captions & metadata in PostgreSQL...")
    with connect_db() as db:
        for s_idx, meta in results.items():
            vurl = f"/media/videos/dummy_vid_{s_idx:03d}.mp4"
            db.execute(
                "UPDATE feed_posts SET caption=? WHERE meme_url=?",
                (meta["caption"], vurl),
            )
            db.execute(
                "UPDATE post_media SET duration=?, width=?, height=?, alt_text=? WHERE url=?",
                (meta["duration"], meta["width"], meta["height"], meta["caption"], vurl),
            )

    print(f"DONE in {time.time() - t0:.1f}s! Replaced {len(results)} videos with real Shorts.")


if __name__ == "__main__":
    main()
