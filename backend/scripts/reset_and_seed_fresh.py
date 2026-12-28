"""Wipe all demo data (keeping only the signed-in owner account) and seed:
- 20 fresh realistic user accounts
- 20 fresh communities (across all categories, mix of open & private)
- 10-20 posts per user (mix of real local videos and images) + realistic comments
- 2-4 posts inside each community
- Zero messages and zero follows involving the owner account so Chats starts empty.

Run: python backend/scripts/reset_and_seed_fresh.py
"""
from __future__ import annotations

import os
import random
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from main import connect_db  # noqa: E402

random.seed(2026)

IMAGES = [
    "/media/uploads/4843a01a326040bb9344c563aa0e3388.jpg",
    "/media/uploads/7c8fc5d112f94f81bda57b26aab04583.jpg",
    "/media/uploads/8e746eab485445a2aae2ace7e632cf0c.jpg",
    "/media/uploads/post_11_525793034fa6f4cf.jpg",
    "/media/uploads/post_12_12f3bb4c23250a69.png",
    "/media/uploads/story_5_7e674f7f2daec1c3.png",
    "/media/uploads/story_6_b07e98433038e98c.jpg",
    "/media/uploads/story_7_1f0ff2b38c6ef9a6.jpg",
    "/media/uploads/story_8_12f3bb4c23250a69.png",
]

VIDEOS = [
    "/media/videos/meme_loop_1.mp4",
    "/media/videos/meme_loop_2.mp4",
    "/media/videos/meme_loop_3.mp4",
    "/media/videos/meme_loop_4.mp4",
]

USERS = [
    ("ananya", "Ananya Sharma", "@ananya.s", "Filmmaker & late-night editor in Mumbai", "#1D9BF0", 1, "Film"),
    ("vihaan", "Vihaan Patel", "@vihaan.p", "Full-stack builder shipping fast", "#0f766e", 1, "Tech"),
    ("ishita", "Ishita Verma", "@ishita.v", "Comedy sketches & chai reviews", "#E11D48", 0, "Comedy"),
    ("kabir_m", "Kabir Mehta", "@kabir.m", "Actor | Indie cinema & theatre", "#F97316", 1, "Acting"),
    ("sanya", "Sanya Kapoor", "@sanya.k", "Meme curator with zero chill", "#9333ea", 0, "Memes"),
    ("arjun_r", "Arjun Rao", "@arjun.r", "Game dev & esports caster", "#0284c7", 1, "Gaming"),
    ("diya", "Diya Nair", "@diya.n", "Digital illustrator & motion art", "#db2777", 0, "Art"),
    ("reyansh", "Reyansh Joshi", "@reyansh.j", "Travel reels & street photography", "#059669", 0, "Photo"),
    ("tara", "Tara Deshmukh", "@tara.d", "Pune foodie hunting best vada pav", "#d97706", 0, "Food"),
    ("neel", "Neel Kulkarni", "@neel.k", "Music producer & lo-fi beats", "#4f46e5", 1, "Music"),
    ("kaira", "Kaira Bansal", "@kaira.b", "Design systems & micro-interactions", "#0d9488", 0, "Design"),
    ("raghav", "Raghav Menon", "@raghav.m", "Cricket analytics & spicy takes", "#2563eb", 0, "Sports"),
    ("zoya_s", "Zoya Siddiqui", "@zoya.s", "Bookstagram, poetry & calm vibes", "#be185d", 0, "Books"),
    ("aditya_k", "Aditya Khanna", "@aditya.k", "Fitness, calisthenics & mindset", "#ea580c", 1, "Fitness"),
    ("mira", "Mira Iyer", "@mira.i", "Minimalist setups & desk tours", "#1e293b", 0, "Tech"),
    ("prisha", "Prisha Malhotra", "@prisha.m", "Standup open mics every Friday", "#7c3aed", 0, "Comedy"),
    ("devansh", "Devansh Gupta", "@devansh.g", "AI experiments & weekend hacks", "#0369a1", 1, "Tech"),
    ("tanvi", "Tanvi Sawant", "@tanvi.s", "Marathi theatre & voice acting", "#c026d3", 0, "Acting"),
    ("siddharth", "Siddharth Bose", "@siddharth.b", "Retro gaming & speedrun clips", "#b91c1c", 0, "Gaming"),
    ("advait", "Advait Chauhan", "@advait.c", "Architectural sketches & zines", "#334155", 0, "Art"),
]

COMMUNITIES = [
    ("mumbai-filmmakers", "Mumbai Filmmakers", "Creator", "Short films, rigs, lighting breakdowns, and weekend shoots across Mumbai.", "open", 1, 1),
    ("indie-devs-india", "Indie Devs India", "Tech", "Ship logs, launch feedback, and late-night debugging sessions.", "open", 1, 1),
    ("chai-and-memes", "Chai & Memes", "Memes", "Fresh OC memes, corporate humor, and relatable hostel chaos.", "open", 1, 1),
    ("theatre-circle", "Stage & Theatre Circle", "Actor", "Monologues, audition calls, and table reads every Sunday.", "private", 1, 1),
    ("lofi-beat-lab", "Lo-Fi Beat Lab", "Creator", "Share stems, sample packs, and midnight beats for feedback.", "open", 1, 1),
    ("bgmi-valorant-hub", "Desi Gamers Hub", "Gaming", "Squad finder, clutch clips, and weekend custom lobbies.", "open", 1, 1),
    ("street-frames", "Street Frames", "Art", "Golden hour walks, candid frames, and color-grading notes.", "open", 1, 1),
    ("pune-food-club", "Pune Food Club", "Open", "Hidden misal spots, late-night bun maska, and cafe reviews.", "open", 1, 1),
    ("ai-builders-club", "AI Builders Club", "Tech", "Prompt workflows, open-source models, and weekend prototypes.", "private", 1, 1),
    ("design-critique", "UI & Motion Critique", "Creator", "Post your Figma screens and micro-interactions for honest feedback.", "open", 1, 1),
    ("hostel-diaries", "Hostel Diaries", "Memes", "Unfiltered exam-week panic, mess food jokes, and college stories.", "open", 1, 1),
    ("cricket-tactics", "Cricket Tactics Room", "Open", "Match threads, bowling stats, and bold tournament predictions.", "open", 1, 1),
    ("sketchbook-daily", "Sketchbook Daily", "Art", "One sketch a day — pencil, ink, or Procreate.", "open", 1, 1),
    ("standup-open-mic", "Standup Open Mic", "Actor", "Tight five drafts, heckler stories, and open mic lineups.", "private", 1, 1),
    ("calisthenics-crew", "Calisthenics Crew", "Influencer", "Form checks, pull-up progressions, and mobility routines.", "open", 1, 1),
    ("minimal-desk-setups", "Minimal Desk Setups", "Tech", "Clean cables, mechanical keyboards, and lighting inspiration.", "open", 1, 1),
    ("marathi-creatives", "Marathi Creatives", "Creator", "Marathi reels, theatre posters, poetry, and local collabs.", "open", 1, 1),
    ("retro-speedruns", "Retro Speedruns", "Gaming", "Classic console clips, PBs, and emulator setups.", "open", 1, 1),
    ("book-club-nights", "Book Club Nights", "Open", "Monthly reads, annotated pages, and cozy Sunday discussions.", "private", 0, 1),
    ("voice-actors-india", "Voice Actors India", "Actor", "Mic tests, dubbing reels, and casting leads.", "private", 1, 1),
]

IMAGE_CAPTIONS = [
    "Caught this frame right before the rain started.",
    "Weekend reset hits different when you unplug for a few hours.",
    "Small progress every single day beats waiting for perfection.",
    "Rate this setup from 1 to 10.",
    "That one moment when everything finally clicks into place.",
    "Found the cleanest lighting spot in the entire neighborhood.",
    "POV: opening your laptop just to fix 'one tiny thing'.",
    "Late night creative sprint — no regrets.",
    "Dropped a fresh experiment today, thoughts?",
    "Golden hour never misses.",
    "Still thinking about this from last weekend.",
    "Zero filter, just good energy.",
]

VIDEO_CAPTIONS = [
    "Quick 15s loop — wait for the end.",
    "Me pretending the deadline isn't tomorrow.",
    "POV: debugging at 2 AM with cold chai.",
    "When someone asks 'can you make the logo bigger?'",
    "Instant mood boost every time I replay this.",
    "One take, no edits — pure chaos.",
    "Testing a fresh video drop on OnChatt!",
    "Tell me this isn't the most accurate clip ever.",
]

COMMUNITY_POST_TEXTS = [
    "Welcome everyone! Drop your latest work in the comments below.",
    "Who's free for a quick collab session this weekend?",
    "Just wrapped up a fresh edit — feedback is always welcome.",
    "Hot take: consistency matters way more than gear.",
    "What's the one tool or habit that improved your craft this month?",
    "Hosting a casual Q&A thread tonight at 9 PM IST.",
]

COMMENT_TEXTS = [
    "This is genuinely awesome!",
    "Clean work — love the framing.",
    "Saving this one for later.",
    "Too relatable honestly haha",
    "10/10 energy right here.",
    "Need the full breakdown on this!",
    "Agreed, couldn't have said it better.",
    "Sending this straight to the group chat.",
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


def main() -> None:
    with connect_db() as db:
        auth_rows = db.execute("SELECT user_id FROM auth_accounts").fetchall()
        keep_ids = {str(r["user_id"]) for r in auth_rows if r["user_id"]}
        print("Preserving auth account user_ids:", sorted(keep_ids))

        # Wipe content & social tables
        tables_to_clear = [
            "community_post_comments",
            "community_join_requests",
            "community_posts",
            "community_members",
            "communities",
            "post_comments",
            "post_media",
            "post_hashtags",
            "hashtag_follows",
            "hashtags",
            "feed_posts",
            "messages",
            "notifications",
            "story_views",
            "stories",
            "follow_requests",
            "follows",
            "saved_posts",
            "blocks",
            "mutes",
            "reports",
            "call_participants",
            "calls",
        ]
        for tbl in tables_to_clear:
            try:
                db.execute(f"DELETE FROM {tbl}")
            except Exception as exc:
                print(f"  skip {tbl}: {exc}")

        # Delete all users except preserved auth accounts
        if keep_ids:
            placeholders = ",".join(["?"] * len(keep_ids))
            db.execute(f"DELETE FROM users WHERE id NOT IN ({placeholders})", tuple(keep_ids))
        else:
            db.execute("DELETE FROM users")

        # Insert 20 fresh users
        for idx, (uid, name, handle, bio, color, verified, specialty) in enumerate(USERS):
            initials = "".join(w[0].upper() for w in name.split()[:2]) or uid[:2].upper()
            avatar_img = IMAGES[idx % len(IMAGES)] if idx % 2 == 0 else ""
            banner_img = IMAGES[(idx + 3) % len(IMAGES)] if idx % 3 == 0 else ""
            db.execute(
                """INSERT INTO users
                   (id,name,handle,status,color,avatar,unread,bio,followers_count,
                    role,verified,specialty,avatar_url,banner_url,public_key,is_private,website,last_seen)
                   VALUES (?,?,?,?,?,?,0,?,0,'Member',?,?,?,?,'',0,'',?)""",
                (
                    uid,
                    name,
                    handle,
                    "Online" if idx % 3 == 0 else "Offline",
                    color,
                    initials,
                    bio,
                    verified,
                    specialty,
                    avatar_img,
                    banner_img,
                    utc_iso_ago(idx * 17),
                ),
            )

        # Seed realistic follows *among the 20 users only* (owner keeps 0 follows & 0 messages)
        follower_counts: dict[str, int] = {u[0]: 0 for u in USERS}
        for i, (uid, *_rest) in enumerate(USERS):
            targets = random.sample([u[0] for u in USERS if u[0] != uid], k=random.randint(3, 7))
            for t in targets:
                db.execute(
                    "INSERT OR IGNORE INTO follows (follower_id, target_id, created_at) VALUES (?,?,?)",
                    (uid, t, utc_iso_ago(random.randint(60, 10000))),
                )
                follower_counts[t] = follower_counts.get(t, 0) + 1
        for uid, cnt in follower_counts.items():
            db.execute("UPDATE users SET followers_count=? WHERE id=?", (cnt, uid))

        # Insert 20 fresh communities (owned by the 20 users)
        total_comm_posts = 0
        for idx, (cid, cname, cat, desc, privacy, allow_posts, allow_comments) in enumerate(COMMUNITIES):
            host_id, host_name, host_handle, *_ = USERS[idx % len(USERS)]
            banner_url = IMAGES[(idx * 2) % len(IMAGES)] if idx % 2 == 0 else ""
            members = random.sample([u[0] for u in USERS], k=random.randint(4, 9))
            if host_id not in members:
                members.append(host_id)
            created_at = utc_iso_ago(random.randint(1000, 30000))
            db.execute(
                """INSERT INTO communities
                   (id,name,category,description,banner_color,banner_url,privacy,
                    allow_member_posts,allow_comments,host_id,host_name,host_role,members_count,created_at)
                   VALUES (?,?,?,?,'#000000',?,?,?,?,?,?,'Member',?,?)""",
                (
                    cid,
                    cname,
                    cat,
                    desc,
                    banner_url,
                    privacy,
                    allow_posts,
                    allow_comments,
                    host_id,
                    host_name,
                    len(members),
                    created_at,
                ),
            )
            for mid in members:
                db.execute(
                    "INSERT OR IGNORE INTO community_members (community_id, user_id, joined_at) VALUES (?,?,?)",
                    (cid, mid, created_at),
                )

            # 2-4 posts per community
            for p_i in range(random.randint(2, 4)):
                author_id = random.choice(members)
                author_obj = next(u for u in USERS if u[0] == author_id)
                has_media = random.random() < 0.65
                is_vid = has_media and (random.random() < 0.3)
                media_url = (
                    random.choice(VIDEOS) if is_vid else (random.choice(IMAGES) if has_media else None)
                )
                media_type = "video" if is_vid else "image"
                db.execute(
                    """INSERT INTO community_posts
                       (community_id,author_id,author_name,author_handle,author_role,
                        kind,text,media_url,media_type,likes,created_at)
                       VALUES (?,?,?,?,'Member',?,?,?,?,?,?)""",
                    (
                        cid,
                        author_id,
                        author_obj[1],
                        author_obj[2],
                        random.choice(["Update", "Collab", "Drop", "Question"]),
                        random.choice(COMMUNITY_POST_TEXTS),
                        media_url,
                        media_type,
                        random.randint(2, 180),
                        utc_iso_ago(random.randint(20, 8000)),
                    ),
                )
                total_comm_posts += 1

        # Insert 10-20 posts per user (mix of videos and images)
        total_posts = 0
        total_videos = 0
        total_comments = 0
        for uid, name, handle, *_ in USERS:
            post_count = random.randint(10, 20)
            for p_i in range(post_count):
                is_video = random.random() < 0.35
                if is_video:
                    media_url = random.choice(VIDEOS)
                    media_type = "video"
                    category = "Video"
                    caption = random.choice(VIDEO_CAPTIONS)
                    total_videos += 1
                else:
                    media_url = random.choice(IMAGES)
                    media_type = "image"
                    category = "Image"
                    caption = random.choice(IMAGE_CAPTIONS)

                mins_ago = random.randint(5, 28000)
                comment_count = random.randint(0, 4)
                likes_count = random.randint(5, 650)

                is_pg = bool(os.environ.get("DATABASE_URL") or os.environ.get("ONCHATT_DATABASE_URL"))
                if is_pg:
                    post_id = db.execute(
                        """INSERT INTO feed_posts
                           (author_id,name,handle,time,meme_url,media_type,caption,
                            likes,comments,category,created_at)
                           VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING id""",
                        (
                            uid,
                            name,
                            handle,
                            relative_label(mins_ago),
                            media_url,
                            media_type,
                            caption,
                            likes_count,
                            comment_count,
                            category,
                            utc_iso_ago(mins_ago),
                        ),
                    ).fetchone()["id"]
                else:
                    cur = db.execute(
                        """INSERT INTO feed_posts
                           (author_id,name,handle,time,meme_url,media_type,caption,
                            likes,comments,category,created_at)
                           VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                        (
                            uid,
                            name,
                            handle,
                            relative_label(mins_ago),
                            media_url,
                            media_type,
                            caption,
                            likes_count,
                            comment_count,
                            category,
                            utc_iso_ago(mins_ago),
                        ),
                    )
                    post_id = cur.lastrowid

                total_posts += 1

                for _c in range(comment_count):
                    commenter = random.choice([u for u in USERS if u[0] != uid])
                    db.execute(
                        """INSERT INTO post_comments (post_id,author,text,likes,created_at)
                           VALUES (?,?,?,?,?)""",
                        (
                            post_id,
                            commenter[1],
                            random.choice(COMMENT_TEXTS),
                            random.randint(0, 35),
                            utc_iso_ago(max(1, mins_ago - random.randint(1, 30))),
                        ),
                    )
                    total_comments += 1

        print(
            f"SEED COMPLETE: users=20 (+{len(keep_ids)} preserved auth), "
            f"communities=20, community_posts={total_comm_posts}, "
            f"feed_posts={total_posts} (videos={total_videos}, images={total_posts - total_videos}), "
            f"comments={total_comments}, messages=0"
        )


if __name__ == "__main__":
    main()
