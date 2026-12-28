"""Add 100 dummy accounts, 200 distinct generated images, and 200 distinct
animated MP4 videos (50 x 15s, 50 x 30s, 50 x 45s, 50 x 60s) WITHOUT deleting
any existing data or touching auth_accounts.

Idempotent: safe to re-run; skips already-existing media files and DB rows.

Run: python backend/scripts/seed_bulk_dummy.py
"""
from __future__ import annotations

import math
import os
import random
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from main import MEDIA_DIR, UPLOADS_DIR, connect_db  # noqa: E402

VIDEOS_DIR = MEDIA_DIR / "videos"
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
VIDEOS_DIR.mkdir(parents=True, exist_ok=True)

FONT_BOLD_PATH = r"C:\Windows\Fonts\arialbd.ttf"
FONT_REG_PATH = r"C:\Windows\Fonts\arial.ttf"
FFMPEG_FONT_BOLD = "C\\:/Windows/Fonts/arialbd.ttf"
FFMPEG_FONT_REG = "C\\:/Windows/Fonts/arial.ttf"

NUM_USERS = 100
IMAGES_PER_USER = 2   # 200 images total
VIDEOS_PER_USER = 2   # 200 videos total
DURATIONS = [15] * 50 + [30] * 50 + [45] * 50 + [60] * 50  # 200 total

IMG_W, IMG_H = 720, 900
VID_W, VID_H = 480, 854
VID_FPS = 10

FIRST_NAMES = [
    "Aarav", "Vivaan", "Aditya", "Vihaan", "Arjun", "Sai", "Reyansh", "Ayaan",
    "Krishna", "Ishaan", "Shaurya", "Atharv", "Advik", "Pranav", "Kabir", "Ritvik",
    "Aarush", "Darsh", "Dhruv", "Kian", "Lakshya", "Manav", "Nakul", "Om",
    "Parth", "Raghav", "Rohan", "Samar", "Tanmay", "Vedant", "Yash", "Zain",
    "Ananya", "Aadhya", "Diya", "Pari", "Saanvi", "Anvi", "Myra", "Sara",
    "Ira", "Kiara", "Riya", "Navya", "Avni", "Meera", "Naina", "Khushi",
    "Tara", "Kavya", "Shruti", "Pooja", "Sneha", "Neha", "Aisha", "Zoya",
    "Manya", "Siya", "Rhea", "Tanvi", "Ishita", "Prisha", "Kaira", "Nisha",
    "Dev", "Harsh", "Kunal", "Nikhil", "Rahul", "Siddharth", "Varun", "Karan",
    "Maya", "Alia", "Bhavna", "Chhavi", "Esha", "Gauri", "Heena", "Jiya",
    "Komal", "Lavanya", "Mahima", "Ovi", "Palak", "Radha", "Sanya", "Urvi",
    "Vidya", "Yuvraj", "Akash", "Chirag", "Deepak", "Gaurav", "Jay", "Kartik",
    "Mohit", "Piyush", "Raj", "Sagar",
]

LAST_NAMES = [
    "Sharma", "Verma", "Patel", "Mehta", "Kapoor", "Nair", "Rao", "Joshi",
    "Kulkarni", "Deshmukh", "Bansal", "Menon", "Siddiqui", "Khanna", "Iyer", "Malhotra",
    "Gupta", "Sawant", "Bose", "Chauhan", "Bhatt", "Shah", "Reddy", "Mishra",
    "Agarwal", "Pandey", "Trivedi", "Chopra", "Sinha", "Thakur", "More", "Pawar",
    "Jain", "Tiwari", "Saxena", "Goyal", "Bhatia", "Sethi", "Arora", "Dutta",
]

SPECIALTIES = [
    "Tech", "Design", "Comedy", "Travel", "Food", "Fitness", "Music",
    "Film", "Gaming", "Photo", "Art", "Books", "Acting", "Memes", "Lifestyle",
]

BIOS = [
    "Building cool stuff and sharing daily snapshots.",
    "Late-night edits, strong chai, and honest takes.",
    "Chasing clean frames and good energy.",
    "Short clips, creative experiments, zero fluff.",
    "Documenting weekends, food spots, and street moments.",
    "Code by day, creator by night.",
    "Minimal setups, maximum curiosity.",
    "Just here to drop reels, memes, and behind-the-scenes.",
    "Collecting stories across cities and studios.",
    "Always learning, always shipping something new.",
]

AVATAR_COLORS = [
    "#1D9BF0", "#0F766E", "#E11D48", "#F97316", "#9333EA", "#0284C7",
    "#DB2777", "#059669", "#D97706", "#4F46E5", "#0D9488", "#2563EB",
    "#BE185D", "#EA580C", "#7C3AED", "#0369A1", "#C026D3", "#B91C1C",
]

PALETTES = [
    ((13, 27, 42), (27, 102, 201), (125, 211, 252)),
    ((24, 15, 45), (124, 58, 237), (244, 114, 182)),
    ((15, 32, 39), (13, 148, 136), (167, 243, 208)),
    ((40, 12, 20), (225, 29, 72), (253, 186, 116)),
    ((28, 25, 23), (234, 88, 12), (253, 224, 71)),
    ((15, 23, 42), (37, 99, 235), (192, 132, 252)),
    ((12, 36, 26), (5, 150, 105), (250, 204, 21)),
    ((32, 16, 40), (192, 38, 211), (56, 189, 248)),
    ((17, 24, 39), (79, 70, 229), (45, 212, 191)),
    ((39, 18, 18), (185, 28, 28), (251, 191, 36)),
    ((18, 28, 38), (2, 132, 199), (110, 231, 183)),
    ((30, 14, 35), (219, 39, 119), (129, 140, 248)),
]

IMAGE_TITLES = [
    "Golden Hour Frame", "Midnight Workspace", "Sunday Reset",
    "City After Rain", "Coffee & Focus", "Quiet Momentum",
    "Clean Lines Only", "Weekend Escape", "Studio Light Check",
    "Color Palette Study", "Neon Reflections", "First Draft Energy",
    "Morning Walk Notes", "Open Road Ahead", "Street Perspective",
    "Minimal Desk Flow", "Creative Sprint", "Chai Break Ritual",
    "Sunset Over rooftops", "Hidden Corner Cafe", "No Filter Needed",
    "Frame By Frame", "Analog Vibes", "Late Night Sketch",
    "Good Energy Only", "Small Daily Wins", "Rainy Window Mood",
    "Acoustic Afternoon", "Prototype v2", "Deep Work Mode",
]

IMAGE_CAPTIONS = [
    "Caught this vibe right before dusk. Thoughts?",
    "Simple moments always end up being the best shots.",
    "Testing a fresh color direction for this week.",
    "Weekend reset hits different offline.",
    "One frame a day keeps the creative block away.",
    "Rate the mood from 1 to 10.",
    "Late-night session paid off cleanly.",
    "Keeping things minimal and focused today.",
    "Dropped a new visual experiment on OnChatt.",
    "Where should I shoot the next set?",
]

VIDEO_TITLES = [
    "Late Night Edit", "Quick Studio Recap", "Beat Drop Loop",
    "Chai & Code Session", "Behind The Scenes", "City Walk Reel",
    "Setup Walkthrough", "One Take Flow", "Weekend Highlights",
    "Creative Breakdown", "Motion Study", "Soundcheck Clip",
    "Street Vibes Cut", "Focus Timer Visual", "Lighting Test",
    "Quick Daily Tip", "Unboxing Preview", "Mini Vlog Drop",
    "Sketch Timelapse", "Live Jam Snippet",
]

VIDEO_CAPTIONS = [
    "{dur}s clip — watch till the progress bar hits the end.",
    "Fresh {dur}s drop straight from tonight's session.",
    "Testing smooth {dur}s vertical reel playback on OnChatt.",
    "Quick {dur}s mood check with ambient sound.",
    "One take, {dur} seconds, zero overthinking.",
    "Save this {dur}s clip for your late-night scroll.",
    "Behind the scenes in {dur} seconds flat.",
    "Looping this {dur}s vibe all weekend.",
]

COMMENT_TEXTS = [
    "Super clean aesthetic!",
    "Loving the color gradient here.",
    "This fits my feed perfectly.",
    "Saved for inspiration!",
    "Need more drops like this.",
    "Plays super smoothly too.",
    "10/10 vibe honestly.",
    "Great pacing on this one!",
    "Sending this to my crew.",
    "Really clean work!",
]


def utc_iso_ago(minutes: int) -> str:
    return (datetime.now(timezone.utc) - timedelta(minutes=minutes)).isoformat()


def relative_label(minutes: int) -> str:
    if minutes < 60:
        return f"{max(1, minutes)}m"
    hours = minutes // 60
    if hours < 24:
        return f"{hours}h"
    return f"{hours // 24}d"


def load_font(path: str, size: int) -> ImageFont.FreeTypeFont:
    try:
        return ImageFont.truetype(path, size)
    except Exception:
        return ImageFont.load_default()


def build_gradient_image(w: int, h: int, c1: tuple, c2: tuple, c3: tuple, angle_idx: int) -> Image.Image:
    # Render smooth gradient on a small grid and upscale with BICUBIC (fast, zero numpy dep)
    gw, gh = 64, 80
    mode = angle_idx % 4
    cx = 0.5 + 0.2 * math.cos(angle_idx)
    cy = 0.35 + 0.15 * math.sin(angle_idx)
    mid = 0.55
    px: list[tuple[int, int, int]] = []
    for yi in range(gh):
        y = yi / (gh - 1)
        for xi in range(gw):
            x = xi / (gw - 1)
            if mode == 0:
                t = 0.6 * x + 0.6 * y
            elif mode == 1:
                t = 0.7 * (1.0 - x) + 0.5 * y
            elif mode == 2:
                t = y * 0.9 + 0.25 * math.sin(x * math.pi)
            else:
                t = math.sqrt((x - cx) ** 2 + (y - cy) ** 2) * 1.15
            if t < 0.0:
                t = 0.0
            elif t > 1.0:
                t = 1.0
            if t <= mid:
                f = t / mid
                r = int(c1[0] * (1.0 - f) + c2[0] * f)
                g = int(c1[1] * (1.0 - f) + c2[1] * f)
                b = int(c1[2] * (1.0 - f) + c2[2] * f)
            else:
                f = (t - mid) / (1.0 - mid)
                r = int(c2[0] * (1.0 - f) + c3[0] * f)
                g = int(c2[1] * (1.0 - f) + c3[1] * f)
                b = int(c2[2] * (1.0 - f) + c3[2] * f)
            px.append((r, g, b))
    small = Image.new("RGB", (gw, gh))
    small.putdata(px)
    return small.resize((w, h), resample=Image.BICUBIC)


def wrap_text(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.FreeTypeFont, max_w: int) -> list[str]:
    words = text.split()
    lines: list[str] = []
    cur = ""
    for w in words:
        cand = f"{cur} {w}".strip()
        bbox = draw.textbbox((0, 0), cand, font=font)
        if bbox[2] - bbox[0] <= max_w or not cur:
            cur = cand
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def generate_image_file(
    out_path: Path,
    idx: int,
    title: str,
    subtitle: str,
    category: str,
    handle: str,
    rng: random.Random,
) -> None:
    if out_path.exists() and out_path.stat().st_size > 2000:
        return
    c1, c2, c3 = PALETTES[idx % len(PALETTES)]
    img = build_gradient_image(IMG_W, IMG_H, c1, c2, c3, idx).convert("RGBA")
    overlay = Image.new("RGBA", (IMG_W, IMG_H), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)

    # Geometric / bokeh accents
    style = idx % 3
    if style == 0:
        for _ in range(7):
            rx = rng.randint(-60, IMG_W)
            ry = rng.randint(-60, IMG_H)
            rr = rng.randint(55, 190)
            alpha = rng.randint(18, 46)
            d.ellipse((rx - rr, ry - rr, rx + rr, ry + rr), fill=(255, 255, 255, alpha))
    elif style == 1:
        cx, cy = IMG_W // 2, IMG_H // 2 - 40
        for step in range(1, 6):
            rr = step * 82
            d.ellipse(
                (cx - rr, cy - rr, cx + rr, cy + rr),
                outline=(255, 255, 255, max(18, 70 - step * 10)),
                width=3,
            )
    else:
        for k in range(5):
            y0 = int(IMG_H * (0.15 + k * 0.16))
            d.rounded_rectangle(
                (rng.randint(-40, 120), y0, IMG_W - rng.randint(-40, 120), y0 + 18),
                radius=9,
                fill=(255, 255, 255, rng.randint(20, 48)),
            )

    # Bottom dark scrim for legibility
    scrim = Image.new("RGBA", (IMG_W, IMG_H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(scrim)
    sd.rounded_rectangle((42, 46, IMG_W - 42, IMG_H - 46), radius=28, fill=(0, 0, 0, 56), outline=(255, 255, 255, 42), width=2)

    img = Image.alpha_composite(img, overlay)
    img = Image.alpha_composite(img, scrim)
    draw = ImageDraw.Draw(img)

    f_chip = load_font(FONT_BOLD_PATH, 24)
    f_title = load_font(FONT_BOLD_PATH, 56)
    f_sub = load_font(FONT_REG_PATH, 29)
    f_foot = load_font(FONT_BOLD_PATH, 25)
    f_num = load_font(FONT_BOLD_PATH, 78)

    # Index watermark top-right on its own RGBA layer (no clipping, true alpha)
    wm_layer = Image.new("RGBA", (IMG_W, IMG_H), (0, 0, 0, 0))
    wm_draw = ImageDraw.Draw(wm_layer)
    wm_draw.text((IMG_W - 84, 78), f"#{idx:03d}", font=f_num, fill=(255, 255, 255, 48), anchor="ra")
    img = Image.alpha_composite(img, wm_layer)
    draw = ImageDraw.Draw(img)

    # Category pill
    chip_label = category.upper()
    cb = draw.textbbox((0, 0), chip_label, font=f_chip)
    cw = (cb[2] - cb[0]) + 40
    draw.rounded_rectangle((84, 92, 84 + cw, 140), radius=24, fill=(255, 255, 255, 220))
    draw.text((104, 102), chip_label, font=f_chip, fill=(17, 24, 39, 255))

    # Title centered vertically-lower
    lines = wrap_text(draw, title, f_title, IMG_W - 180)
    ty = 360
    for line in lines[:3]:
        draw.text((86, ty), line, font=f_title, fill=(255, 255, 255, 255))
        ty += 70

    # Subtitle
    sub_lines = wrap_text(draw, subtitle, f_sub, IMG_W - 180)
    sy = ty + 20
    for line in sub_lines[:3]:
        draw.text((86, sy), line, font=f_sub, fill=(241, 245, 249, 225))
        sy += 40

    # Footer bar
    draw.line((86, IMG_H - 134, IMG_W - 86, IMG_H - 134), fill=(255, 255, 255, 70), width=2)
    draw.text((86, IMG_H - 112), handle, font=f_foot, fill=(255, 255, 255, 240))
    draw.text((IMG_W - 205, IMG_H - 112), "ONCHATT", font=f_chip, fill=(255, 255, 255, 175))

    img.convert("RGB").save(out_path, "JPEG", quality=84, optimize=True)


def generate_video_poster(
    poster_path: Path,
    thumb_path: Path,
    idx: int,
    title: str,
    category: str,
    handle: str,
    duration_sec: int,
    rng: random.Random,
) -> None:
    c1, c2, c3 = PALETTES[(idx + 5) % len(PALETTES)]
    img = build_gradient_image(VID_W, VID_H, c1, c2, c3, idx + 3).convert("RGBA")
    overlay = Image.new("RGBA", (VID_W, VID_H), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)

    # Bokeh & circles
    for _ in range(6):
        rx = rng.randint(-40, VID_W + 40)
        ry = rng.randint(40, VID_H - 80)
        rr = rng.randint(45, 145)
        d.ellipse((rx - rr, ry - rr, rx + rr, ry + rr), fill=(255, 255, 255, rng.randint(16, 38)))

    # Subtle vertical framing
    d.rounded_rectangle((28, 36, VID_W - 28, VID_H - 36), radius=24, fill=(0, 0, 0, 52), outline=(255, 255, 255, 34), width=2)

    img = Image.alpha_composite(img, overlay)
    draw = ImageDraw.Draw(img)

    f_chip = load_font(FONT_BOLD_PATH, 19)
    f_title = load_font(FONT_BOLD_PATH, 42)
    f_sub = load_font(FONT_REG_PATH, 22)
    f_dur = load_font(FONT_BOLD_PATH, 20)

    # Top-left category pill
    cat_txt = category.upper()
    cb = draw.textbbox((0, 0), cat_txt, font=f_chip)
    draw.rounded_rectangle((50, 62, 50 + (cb[2] - cb[0]) + 30, 98), radius=18, fill=(255, 255, 255, 225))
    draw.text((65, 69), cat_txt, font=f_chip, fill=(17, 24, 39, 255))

    # Top-right duration pill
    dur_txt = f"0:{duration_sec:02d}" if duration_sec < 60 else "1:00"
    db_box = draw.textbbox((0, 0), dur_txt, font=f_dur)
    dw = (db_box[2] - db_box[0]) + 28
    draw.rounded_rectangle((VID_W - 50 - dw, 62, VID_W - 50, 98), radius=18, fill=(0, 0, 0, 150))
    draw.text((VID_W - 50 - dw + 14, 68), dur_txt, font=f_dur, fill=(255, 255, 255, 255))

    # Center title
    lines = wrap_text(draw, title, f_title, VID_W - 110)
    ty = 270
    for line in lines[:3]:
        bb = draw.textbbox((0, 0), line, font=f_title)
        lw = bb[2] - bb[0]
        draw.text(((VID_W - lw) // 2, ty), line, font=f_title, fill=(255, 255, 255, 255))
        ty += 54

    # Handle under title
    hb = draw.textbbox((0, 0), handle, font=f_sub)
    draw.text(((VID_W - (hb[2] - hb[0])) // 2, ty + 14), handle, font=f_sub, fill=(241, 245, 249, 225))

    # Progress bar track on its own RGBA layer so alpha blends cleanly
    track_layer = Image.new("RGBA", (VID_W, VID_H), (0, 0, 0, 0))
    td = ImageDraw.Draw(track_layer)
    td.rounded_rectangle((56, 616, VID_W - 56, 628), radius=6, fill=(255, 255, 255, 78))
    img = Image.alpha_composite(img, track_layer)

    rgb = img.convert("RGB")
    rgb.save(poster_path, "PNG")
    if not thumb_path.exists() or thumb_path.stat().st_size < 1000:
        rgb.save(thumb_path, "JPEG", quality=82, optimize=True)


def encode_video_job(job: dict) -> tuple[int, bool, str]:
    idx: int = job["idx"]
    out_path: Path = job["out_path"]
    thumb_path: Path = job["thumb_path"]
    duration: int = job["duration"]
    title: str = job["title"]
    category: str = job["category"]
    handle: str = job["handle"]
    freq: float = job["freq"]
    tmp_dir: Path = job["tmp_dir"]

    if out_path.exists() and out_path.stat().st_size > 10000 and thumb_path.exists():
        return idx, True, "cached"

    poster_path = tmp_dir / f"poster_{idx:03d}.png"
    rng = random.Random(7000 + idx)
    generate_video_poster(poster_path, thumb_path, idx, title, category, handle, duration, rng)

    bar_x = 56
    bar_w = VID_W - 112
    bar_y = 616
    head_w = 34
    pulse_w = 22
    dur_label = f"00\\:{duration:02d}" if duration < 60 else "01\\:00"

    # Use overlay filter (where `t` is presentation timestamp in seconds) for
    # smooth, properly bounded playhead + pulsing accent bar + live timer.
    fc = (
        f"[0:v]drawtext=fontfile='{FFMPEG_FONT_REG}':"
        f"text='%{{eif\\:trunc(t/60)\\:d\\:2}}\\:%{{eif\\:mod(trunc(t)\\,60)\\:d\\:2}} / {dur_label}':"
        f"fontcolor=white@0.92:fontsize=20:x=(w-text_w)/2:y=648[base];"
        f"[base][2:v]overlay=x='{bar_x}+({bar_w}-{head_w})*min(1,t/{duration})':y={bar_y}:shortest=1[v1];"
        f"[v1][3:v]overlay=x='{bar_x}+({bar_w}-{pulse_w})*(0.5+0.5*sin(t*1.6))':y=592:shortest=1[vout]"
    )
    af = f"volume=0.035,afade=t=in:st=0:d=0.6,afade=t=out:st={max(0.1, duration - 0.8):.1f}:d=0.8"

    cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-loop", "1", "-framerate", str(VID_FPS), "-t", str(duration), "-i", str(poster_path),
        "-f", "lavfi", "-i", f"sine=frequency={freq:.1f}:sample_rate=44100:duration={duration}",
        "-f", "lavfi", "-i", f"color=c=white:s={head_w}x12:r={VID_FPS}:d={duration}",
        "-f", "lavfi", "-i", f"color=c=#38BDF8:s={pulse_w}x6:r={VID_FPS}:d={duration}",
        "-filter_complex", fc,
        "-map", "[vout]", "-map", "1:a",
        "-af", af,
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "32",
        "-maxrate", "160k", "-bufsize", "320k",
        "-pix_fmt", "yuv420p", "-profile:v", "main", "-level", "3.1",
        "-g", str(VID_FPS * 5),
        "-c:a", "aac", "-ar", "44100", "-ac", "1", "-b:a", "24k",
        "-movflags", "+faststart",
        "-shortest",
        str(out_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    try:
        poster_path.unlink(missing_ok=True)
    except Exception:
        pass
    if res.returncode != 0 or not out_path.exists() or out_path.stat().st_size == 0:
        return idx, False, (res.stderr or "ffmpeg failed").strip()[:300]
    return idx, True, f"{out_path.stat().st_size}B"


def main() -> None:
    t0 = time.time()
    rng = random.Random(20261222)

    # Shuffled exact durations: 50 x 15s, 50 x 30s, 50 x 45s, 50 x 60s
    durations = list(DURATIONS)
    rng.shuffle(durations)

    # Build 100 deterministic dummy users
    users_data: list[dict] = []
    used_handles: set[str] = set()
    for i in range(1, NUM_USERS + 1):
        uid = f"dummy_u{i:03d}"
        first = FIRST_NAMES[(i - 1) % len(FIRST_NAMES)]
        last = LAST_NAMES[(i * 7 + i // 10) % len(LAST_NAMES)]
        name = f"{first} {last}"
        base_handle = f"@{first.lower()}.{last.lower()}"
        handle = base_handle if base_handle not in used_handles else f"{base_handle}{i}"
        used_handles.add(handle)
        initials = (first[0] + last[0]).upper()
        users_data.append({
            "id": uid,
            "name": name,
            "handle": handle,
            "initials": initials,
            "bio": BIOS[(i - 1) % len(BIOS)],
            "color": AVATAR_COLORS[(i - 1) % len(AVATAR_COLORS)],
            "verified": 1 if i % 5 == 0 else 0,
            "specialty": SPECIALTIES[(i - 1) % len(SPECIALTIES)],
            "status": "Online" if i % 3 == 0 else "Offline",
            "last_seen": utc_iso_ago((i * 11) % 3000),
            "avatar_url": f"/media/uploads/dummy_img_{(i * 2 - 1):03d}.jpg" if i % 5 != 0 else "",
            "banner_url": f"/media/uploads/dummy_img_{((i * 2) % 200) or 200:03d}.jpg" if i % 3 == 0 else "",
        })

    # Step 1: Generate 200 distinct images
    print(f"[1/3] Generating {NUM_USERS * IMAGES_PER_USER} images ({IMG_W}x{IMG_H})...")
    image_meta: list[dict] = []
    img_idx = 0
    for u in users_data:
        for slot in range(IMAGES_PER_USER):
            img_idx += 1
            title = IMAGE_TITLES[(img_idx - 1) % len(IMAGE_TITLES)]
            subtitle = f"{u['specialty']} visual drop #{img_idx:03d} by {u['name']}"
            fname = f"dummy_img_{img_idx:03d}.jpg"
            fpath = UPLOADS_DIR / fname
            generate_image_file(fpath, img_idx, title, subtitle, u["specialty"], u["handle"], random.Random(3000 + img_idx))
            image_meta.append({
                "idx": img_idx,
                "url": f"/media/uploads/{fname}",
                "user": u,
                "title": title,
                "caption": f"{title} — {rng.choice(IMAGE_CAPTIONS)}",
            })
    t_img = time.time()
    print(f"      Done images in {t_img - t0:.1f}s")

    # Step 2: Generate 200 distinct animated MP4 videos in parallel
    print(f"[2/3] Generating {NUM_USERS * VIDEOS_PER_USER} MP4 videos (50x15s, 50x30s, 50x45s, 50x60s)...")
    video_meta: list[dict] = []
    jobs: list[dict] = []
    freq_pool = [196.0, 220.0, 246.94, 261.63, 293.66, 329.63, 349.23, 392.0]
    vid_idx = 0
    with tempfile.TemporaryDirectory(prefix="onchatt_seed_") as tmp_dir_str:
        tmp_dir = Path(tmp_dir_str)
        for u in users_data:
            for slot in range(VIDEOS_PER_USER):
                vid_idx += 1
                dur = durations[vid_idx - 1]
                title = VIDEO_TITLES[(vid_idx - 1) % len(VIDEO_TITLES)]
                fname = f"dummy_vid_{vid_idx:03d}.mp4"
                tname = f"dummy_vid_thumb_{vid_idx:03d}.jpg"
                out_path = VIDEOS_DIR / fname
                thumb_path = UPLOADS_DIR / tname
                jobs.append({
                    "idx": vid_idx,
                    "out_path": out_path,
                    "thumb_path": thumb_path,
                    "duration": dur,
                    "title": title,
                    "category": u["specialty"],
                    "handle": u["handle"],
                    "freq": freq_pool[(vid_idx - 1) % len(freq_pool)],
                    "tmp_dir": tmp_dir,
                })
                video_meta.append({
                    "idx": vid_idx,
                    "url": f"/media/videos/{fname}",
                    "thumb_url": f"/media/uploads/{tname}",
                    "duration": dur,
                    "user": u,
                    "title": title,
                    "caption": rng.choice(VIDEO_CAPTIONS).format(dur=dur),
                })

        failures = []
        done_count = 0
        with ThreadPoolExecutor(max_workers=8) as ex:
            futs = [ex.submit(encode_video_job, j) for j in jobs]
            for fut in as_completed(futs):
                v_idx, ok, info = fut.result()
                done_count += 1
                if not ok:
                    failures.append((v_idx, info))
                if done_count % 25 == 0 or done_count == len(jobs):
                    print(f"      Encoded {done_count}/{len(jobs)} videos ({time.time() - t_img:.1f}s)")
        if failures:
            print(f"ERROR: {len(failures)} videos failed:", failures[:5])
            raise SystemExit(1)

    t_vid = time.time()
    print(f"      Done videos in {t_vid - t_img:.1f}s")

    # Step 3: Insert into database (additive & idempotent)
    print("[3/3] Inserting users, follows, posts, media, and comments into DB...")
    is_pg = bool(os.environ.get("DATABASE_URL") or os.environ.get("ONCHATT_DATABASE_URL"))
    inserted_users = 0
    inserted_images = 0
    inserted_videos = 0
    inserted_comments = 0
    inserted_follows = 0

    with connect_db() as db:
        auth_ids = {str(r["user_id"]) for r in db.execute("SELECT user_id FROM auth_accounts").fetchall() if r["user_id"]}
        existing_user_ids = {r["id"] for r in db.execute("SELECT id FROM users").fetchall()}
        existing_handles = {str(r["handle"]).lower() for r in db.execute("SELECT handle FROM users").fetchall() if r["handle"]}
        existing_media_urls = {str(r["meme_url"]) for r in db.execute("SELECT meme_url FROM feed_posts").fetchall() if r["meme_url"]}

        # Insert 100 dummy users (followers_count=0 because get_users sums follows table)
        for u in users_data:
            if u["id"] in existing_user_ids:
                continue
            handle = u["handle"]
            if handle.lower() in existing_handles:
                handle = f"{handle}.{u['id'][-3:]}"
                u["handle"] = handle
            existing_handles.add(handle.lower())
            db.execute(
                """INSERT INTO users
                   (id,name,handle,status,color,avatar,unread,bio,followers_count,
                    role,verified,specialty,avatar_url,banner_url,public_key,is_private,website,last_seen)
                   VALUES (?,?,?,?,?,?,0,?,0,'Member',?,?,?,?,'',0,'',?)""",
                (
                    u["id"], u["name"], handle, u["status"], u["color"], u["initials"],
                    u["bio"], u["verified"], u["specialty"], u["avatar_url"],
                    u["banner_url"], u["last_seen"],
                ),
            )
            inserted_users += 1

        # Seed realistic follows strictly among dummy accounts (never touch auth_accounts)
        dummy_ids = [u["id"] for u in users_data if u["id"] not in auth_ids]
        for uid in dummy_ids:
            existing_f = db.execute("SELECT COUNT(*) AS c FROM follows WHERE follower_id=?", (uid,)).fetchone()["c"]
            if existing_f > 0:
                continue
            targets = rng.sample([x for x in dummy_ids if x != uid], k=rng.randint(3, 8))
            for tid in targets:
                db.execute(
                    "INSERT OR IGNORE INTO follows (follower_id, target_id, created_at) VALUES (?,?,?)",
                    (uid, tid, utc_iso_ago(rng.randint(60, 20000))),
                )
                inserted_follows += 1

        # Interleave images & videos across recent-to-past timestamps so Explore/All/Video look rich
        all_posts = []
        for item in image_meta:
            all_posts.append(("image", item))
        for item in video_meta:
            all_posts.append(("video", item))
        rng.shuffle(all_posts)

        for p_order, (mtype, item) in enumerate(all_posts):
            url = item["url"]
            if url in existing_media_urls:
                continue
            u = item["user"]
            mins_ago = 2 + p_order * 45 + rng.randint(0, 25)
            likes_count = rng.randint(12, 1650)
            comment_count = rng.randint(0, 4)
            created_at = utc_iso_ago(mins_ago)
            category = "Video" if mtype == "video" else "Image"

            if is_pg:
                post_id = db.execute(
                    """INSERT INTO feed_posts
                       (author_id,name,handle,time,meme_url,media_type,caption,
                        likes,comments,category,created_at)
                       VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING id""",
                    (
                        u["id"], u["name"], u["handle"], relative_label(mins_ago),
                        url, mtype, item["caption"], likes_count, comment_count,
                        category, created_at,
                    ),
                ).fetchone()["id"]
            else:
                cur = db.execute(
                    """INSERT INTO feed_posts
                       (author_id,name,handle,time,meme_url,media_type,caption,
                        likes,comments,category,created_at)
                       VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                    (
                        u["id"], u["name"], u["handle"], relative_label(mins_ago),
                        url, mtype, item["caption"], likes_count, comment_count,
                        category, created_at,
                    ),
                )
                post_id = cur.lastrowid

            # Matching post_media row with accurate dimensions & duration
            if mtype == "video":
                db.execute(
                    """INSERT INTO post_media
                       (post_id,media_type,url,thumb_url,position,width,height,duration,alt_text)
                       VALUES (?,?,?,?,0,?,?,?,?)""",
                    (
                        int(post_id), "video", url, item["thumb_url"],
                        VID_W, VID_H, float(item["duration"]), item["title"],
                    ),
                )
                inserted_videos += 1
            else:
                db.execute(
                    """INSERT INTO post_media
                       (post_id,media_type,url,thumb_url,position,width,height,duration,alt_text)
                       VALUES (?,?,?,?,0,?,?,?,?)""",
                    (
                        int(post_id), "image", url, None,
                        IMG_W, IMG_H, None, item["title"],
                    ),
                )
                inserted_images += 1

            for _ in range(comment_count):
                commenter = rng.choice([x for x in users_data if x["id"] != u["id"]])
                db.execute(
                    """INSERT INTO post_comments (post_id,author,text,likes,created_at)
                       VALUES (?,?,?,?,?)""",
                    (
                        int(post_id),
                        commenter["name"],
                        rng.choice(COMMENT_TEXTS),
                        rng.randint(0, 42),
                        utc_iso_ago(max(1, mins_ago - rng.randint(1, 20))),
                    ),
                )
                inserted_comments += 1

        # Final totals
        total_users = db.execute("SELECT COUNT(*) AS c FROM users").fetchone()["c"]
        total_posts = db.execute("SELECT COUNT(*) AS c FROM feed_posts").fetchone()["c"]
        total_vid_posts = db.execute("SELECT COUNT(*) AS c FROM feed_posts WHERE media_type='video'").fetchone()["c"]
        total_img_posts = db.execute("SELECT COUNT(*) AS c FROM feed_posts WHERE media_type='image'").fetchone()["c"]

    img_bytes = sum((UPLOADS_DIR / f"dummy_img_{i:03d}.jpg").stat().st_size for i in range(1, 201))
    vid_bytes = sum((VIDEOS_DIR / f"dummy_vid_{i:03d}.mp4").stat().st_size for i in range(1, 201))
    thumb_bytes = sum((UPLOADS_DIR / f"dummy_vid_thumb_{i:03d}.jpg").stat().st_size for i in range(1, 201))

    print(
        f"\nDONE in {time.time() - t0:.1f}s\n"
        f"  Added: users={inserted_users}, images={inserted_images}, videos={inserted_videos}, "
        f"comments={inserted_comments}, follows={inserted_follows}\n"
        f"  DB totals: users={total_users}, feed_posts={total_posts} "
        f"(images={total_img_posts}, videos={total_vid_posts})\n"
        f"  Disk size: images={img_bytes/1024/1024:.1f} MB, videos={vid_bytes/1024/1024:.1f} MB, "
        f"video_thumbs={thumb_bytes/1024/1024:.1f} MB"
    )


if __name__ == "__main__":
    main()
