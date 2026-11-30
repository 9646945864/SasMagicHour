#!/usr/bin/env python3
"""
photo-to-ads: turn ONE product photo into scroll-stopping vertical video ads
using the Magic Hour image-to-video API.

  python ad_generator.py --image product.jpg --product "Ember Mug" \
      --benefit "Keeps coffee hot for *3 hours*" --cta "Shop now" \
      --problem "Is your coffee *cold* by 9am?" --offer "20% off this week"

What you get (in --out, default ./ads):
  story_ad.mp4         ONE 12-20s ad: problem hook -> benefit -> proof -> end card,
                       stitched from all the Magic Hour clips with smooth transitions
  ad_01_hero.mp4 ...   short single-scene ads (one per camera style)
  raw/                 the raw Magic Hour clips
  results.csv          angle, hook, model, credits, render time per clip
  summary.md           totals for your post ("1 photo -> X ads, Y credits, Z min")
  grid.jpg             contact sheet of every ad (good post thumbnail)

Tip: wrap words in *stars* to highlight them in yellow. Numbers are highlighted automatically.
Add --dry-run to test everything for free (no API calls; motion is faked with a zoom).
"""

import argparse
import csv
import os
import re
import shutil
import subprocess
import sys
import textwrap
import time
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

W, H = 1080, 1920   # vertical 9:16 for TikTok / Reels / Shorts
FPS = 30
XFADE = 0.4          # transition length between scenes (seconds)
END_HOLD = 2.4       # extra seconds the last frame is held for the end card
YELLOW = (255, 214, 10, 255)
WHITE = (255, 255, 255, 255)

# Each angle = one Magic Hour clip (one camera style). {product}/{benefit} are filled in.
ANGLES = [
    {"key": "hero",
     "prompt": "Slow, smooth camera push-in toward the product. Soft studio lighting, clean "
               "background. Keep the product's shape, colors, logo and packaging exactly the "
               "same. No added text.",
     "hook": "Meet {product}."},
    {"key": "benefit",
     # small arc only: the photo shows one side, and big turns make the AI invent the back
     "prompt": "The camera arcs slowly about 20 degrees around the front of the product; the "
               "front stays toward the camera. Premium commercial look, gentle reflections. "
               "Keep the product identical and never show or invent sides that aren't in the "
               "photo. No added text.",
     "hook": "{benefit}"},
    {"key": "lifestyle",
     "prompt": "The product sits in a bright, cozy real-life setting with warm sunlight moving "
               "slowly across it, subtle background depth of field. Keep the product identical. "
               "No added text.",
     "hook": "Your new *everyday* favorite."},
    {"key": "reveal",
     "prompt": "Dramatic reveal: the scene starts dark, then a sweep of light moves across and "
               "reveals the product. Cinematic, high contrast. Keep the product identical. "
               "No added text.",
     "hook": "You didn't know you *needed* this."},
    {"key": "detail",
     "prompt": "Macro close-up, camera glides slowly across the product's surface and details, "
               "shallow depth of field. Keep the product identical. No added text.",
     "hook": "Look *closer*."},
    {"key": "energy",
     "prompt": "Energetic, fast but smooth camera move toward the product with subtle floating "
               "light particles, bold advertising style. Keep the product identical. No added text.",
     "hook": "POV: you *finally* found it."},
]

# Rough credits/second for the estimate shown before anything is charged.
# Source: Magic Hour starter recipes (ltx-2.5, 480p, no audio = 24 credits/sec).
KNOWN_RATES = {("ltx-2.5", "480p", False): 24}


# ---------------------------------------------------------------- basics

def ffmpeg_bin() -> str:
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    try:
        import imageio_ffmpeg  # bundles an ffmpeg binary
        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        sys.exit("ffmpeg not found. Run: pip install imageio-ffmpeg")


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stderr[-2500:])
        raise RuntimeError("ffmpeg failed")


def load_font(size: int):
    for c in ["/System/Library/Fonts/Supplemental/Arial Black.ttf",   # macOS
              "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
              "/Library/Fonts/Arial Bold.ttf",
              "C:/Windows/Fonts/ariblk.ttf",                          # Windows
              "C:/Windows/Fonts/arialbd.ttf",
              "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"]:  # Linux
        if Path(c).exists():
            return ImageFont.truetype(c, size)
    return ImageFont.load_default(size=size)


def load_dotenv():
    """Read MAGIC_HOUR_API_KEY from a local .env file if one exists."""
    env = Path(".env")
    if env.is_file():
        for line in env.read_text().splitlines():
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def plain(text: str) -> str:
    return text.replace("*", "")


# ---------------------------------------------------------------- graphics

def rich_lines(text: str, width: int):
    """Wrap text and mark which words are highlighted (*word* or contains a digit)."""
    words, hl, on = [], [], False
    for tok in text.split():
        start, end = tok.startswith("*"), tok.endswith("*") and len(tok) > 1
        if start:
            on = True
        w = tok.strip("*")
        words.append(w)
        hl.append(on or bool(re.search(r"\d", w)))
        if end:
            on = False
    lines, cur, n = [], [], 0
    for w, h in zip(words, hl):
        if cur and n + 1 + len(w) > width:
            lines.append(cur)
            cur, n = [], 0
        cur.append((w, h))
        n += len(w) + (1 if n else 0)
    if cur:
        lines.append(cur)
    return lines


def caption_png(text: str, path: Path, size: int = 92, y: int = 330, width: int = 16):
    """Big bold caption, white with thick outline, highlighted words in yellow."""
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    font = load_font(size)
    space = d.textlength(" ", font=font)
    line_h = int(size * 1.18)
    for i, line in enumerate(rich_lines(text, width)):
        total = sum(d.textlength(w, font=font) for w, _ in line) + space * (len(line) - 1)
        x = (W - total) / 2
        for w, h in line:
            d.text((x, y + i * line_h), w, font=font, fill=YELLOW if h else WHITE,
                   stroke_width=max(6, size // 12), stroke_fill=(0, 0, 0, 255))
            x += d.textlength(w, font=font) + space
    img.save(path)


def end_card_png(path: Path, product: str, cta: str, offer: str = "", tag: bool = True):
    """Dark overlay + product name + optional offer + yellow CTA button."""
    img = Image.new("RGBA", (W, H), (0, 0, 0, 150))
    d = ImageDraw.Draw(img)
    y = 640
    f_name = load_font(104)
    for line in textwrap.wrap(product, 14):
        tw = d.textlength(line, font=f_name)
        d.text(((W - tw) / 2, y), line, font=f_name, fill=WHITE,
               stroke_width=6, stroke_fill=(0, 0, 0, 255))
        y += 124
    if offer:
        y += 30
        f_off = load_font(64)
        for line in textwrap.wrap(plain(offer), 24):
            tw = d.textlength(line, font=f_off)
            d.text(((W - tw) / 2, y), line, font=f_off, fill=YELLOW,
                   stroke_width=4, stroke_fill=(0, 0, 0, 255))
            y += 80
    y += 70
    f_cta = load_font(68)
    label = plain(cta).upper()
    tw = d.textlength(label, font=f_cta)
    bw, bh = max(tw + 140, 560), 150
    d.rounded_rectangle([(W - bw) / 2, y, (W + bw) / 2, y + bh], radius=75, fill=YELLOW)
    d.text(((W - tw) / 2, y + (bh - 80) / 2), label, font=f_cta, fill=(0, 0, 0, 255))
    if tag:
        f_tag = load_font(30)
        t = "Made with the Magic Hour API"
        d.text(((W - d.textlength(t, font=f_tag)) / 2, 1800), t, font=f_tag,
               fill=(255, 255, 255, 200))
    img.save(path)


# ---------------------------------------------------------------- video

def normalize(src: Path, dst: Path, hold: float = 0.0):
    """Scale/crop to 1080x1920 @30fps; optionally freeze the last frame for `hold` seconds."""
    vf = (f"scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},setsar=1,"
          f"fps={FPS},format=yuv420p")
    if hold:
        vf += f",tpad=stop_mode=clone:stop_duration={hold}"
    run([ffmpeg_bin(), "-y", "-i", str(src), "-vf", vf, "-an",
         "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", str(dst)])


def duration(path: Path) -> float:
    r = subprocess.run([ffmpeg_bin(), "-i", str(path)], capture_output=True, text=True)
    m = re.search(r"Duration: (\d+):(\d+):([\d.]+)", r.stderr)
    return int(m[1]) * 3600 + int(m[2]) * 60 + float(m[3]) if m else 0.0


def stitch(clips, dst: Path):
    """Join normalized clips with crossfades."""
    if len(clips) == 1:
        shutil.copy(clips[0], dst)
        return
    cmd = [ffmpeg_bin(), "-y"]
    for c in clips:
        cmd += ["-i", str(c)]
    fc, last, t = [], "[0:v]", 0.0
    for i in range(1, len(clips)):
        t += duration(clips[i - 1]) - XFADE
        out = f"[x{i}]"
        fc.append(f"{last}[{i}:v]xfade=transition=fade:duration={XFADE}:offset={t:.3f}{out}")
        last = out
    cmd += ["-filter_complex", ";".join(fc), "-map", last, "-c:v", "libx264",
            "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", str(dst)]
    run(cmd)


def render(base: Path, out: Path, overlays, music: str = "", keep_audio: bool = False):
    """Burn timed overlays onto `base`. Each overlay: (png, start, end, slide).
    Overlays fade in/out; captions (slide=True) also rise into place."""
    total = duration(base)
    cmd = [ffmpeg_bin(), "-y", "-i", str(base)]
    for png, s, e, _ in overlays:
        cmd += ["-loop", "1", "-t", f"{e - s:.3f}", "-i", str(png)]
    if music:
        cmd += ["-stream_loop", "-1", "-i", music]
    fc, last = [], "[0:v]"
    for i, (png, s, e, slide) in enumerate(overlays, 1):
        dur = e - s
        fc.append(f"[{i}:v]format=rgba,fade=in:st=0:d=0.25:alpha=1,"
                  f"fade=out:st={max(dur - 0.25, 0):.3f}:d=0.25:alpha=1,"
                  f"setpts=PTS-STARTPTS+{s:.3f}/TB[o{i}]")
        y = f"'if(lt(t-{s:.3f},0.3),60*(1-(t-{s:.3f})/0.3),0)'" if slide else "0"
        fc.append(f"{last}[o{i}]overlay=0:{y}:enable='between(t,{s:.3f},{e:.3f})'[v{i}]")
        last = f"[v{i}]"
    maps = ["-map", last]
    if music:
        a = len(overlays) + 1
        fc.append(f"[{a}:a]atrim=0:{total:.3f},afade=t=in:d=0.5,"
                  f"afade=t=out:st={max(total - 1.2, 0):.3f}:d=1.2,volume=0.8[aout]")
        maps += ["-map", "[aout]"]
    elif keep_audio:
        maps += ["-map", "0:a?"]
    cmd += ["-filter_complex", ";".join(fc), *maps, "-t", f"{total:.3f}",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-movflags", "+faststart", str(out)]
    run(cmd)


def fake_clip(image: Path, out: Path, seconds: float):
    """Dry-run stand-in for a Magic Hour clip: a slow zoom on the photo (free)."""
    frames = int(seconds * FPS)
    run([ffmpeg_bin(), "-y", "-loop", "1", "-i", str(image), "-vf",
         f"scale=1440:2560:force_original_aspect_ratio=increase,crop=1440:2560,"
         f"zoompan=z='1+0.15*on/{frames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':"
         f"d={frames}:s={W}x{H}:fps={FPS}",
         "-t", str(seconds), "-pix_fmt", "yuv420p", str(out)])


def contact_sheet(videos, out: Path):
    thumbs = []
    for v in videos:
        png = v.with_suffix(".thumb.png")
        t = max(duration(v) * 0.25, 0.5)
        run([ffmpeg_bin(), "-y", "-ss", f"{t:.2f}", "-i", str(v), "-frames:v", "1",
             "-vf", "scale=360:640", str(png)])
        thumbs.append(Image.open(png))
    cols = min(4, len(thumbs))
    rows = (len(thumbs) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * 372 + 12, rows * 652 + 12), (18, 18, 18))
    for i, t in enumerate(thumbs):
        r, c = divmod(i, cols)
        sheet.paste(t, (12 + c * 372, 12 + r * 652))
    sheet.save(out, quality=90)
    for v in videos:
        v.with_suffix(".thumb.png").unlink(missing_ok=True)


# ---------------------------------------------------------------- ad builders

def build_story(raws, out: Path, work: Path, a):
    """One ad from all clips: problem hook -> benefit -> proof/extra -> end card."""
    norm = []
    for i, r in enumerate(raws):
        dst = work / f"story_{i}.mp4"
        normalize(r, dst, hold=END_HOLD if i == len(raws) - 1 else 0)
        norm.append(dst)
    base = work / "story_base.mp4"
    stitch(norm, base)
    total = duration(base)
    end_start = total - END_HOLD - 0.3

    lines = [a.problem or "You need to *see* this.", a.benefit]
    if a.proof:
        lines.append(a.proof)
    lines += [plain(x["hook"]).format(product=a.product, benefit=plain(a.benefit))
              for x in ANGLES[2:]]  # extra lines if there are more scenes than lines

    # One caption per scene; with a single clip, split it between hook and benefit.
    scenes = len(raws)
    starts = [i * (a.seconds - XFADE) for i in range(scenes)]
    if scenes == 1:
        mid = min(2.6, end_start / 2)
        spans = [(0.1, mid), (mid, end_start)]
    else:
        spans = [(s + (0.1 if i == 0 else 0.25), (starts[i + 1] if i + 1 < scenes else end_start))
                 for i, s in enumerate(starts)]
    overlays = []
    for i, (s, e) in enumerate(spans):
        if e - s < 0.8:
            continue
        png = work / f"story_cap_{i}.png"
        caption_png(lines[i] if i < len(lines) else lines[-1], png)
        overlays.append((png, s, e - 0.05, True))
    card = work / "story_end.png"
    end_card_png(card, a.product, a.cta, a.offer, tag=not a.no_tag)
    overlays.append((card, end_start, total, False))
    render(base, out, overlays, music=a.music)


def build_single(raw: Path, out: Path, work: Path, hook: str, a):
    """Short single-scene ad: hook caption, then a quick end card."""
    base = work / f"{out.stem}_base.mp4"
    normalize(raw, base, hold=1.6)
    total = duration(base)
    cap, card = work / f"{out.stem}_cap.png", work / f"{out.stem}_end.png"
    caption_png(hook, cap)
    end_card_png(card, a.product, a.cta, a.offer, tag=not a.no_tag)
    end_start = total - 1.9
    render(base, out, [(cap, 0.1, end_start, True), (card, end_start, total, False)],
           music=a.music, keep_audio=a.audio)


# ---------------------------------------------------------------- main

def main():
    p = argparse.ArgumentParser(description="One product photo -> video ads (Magic Hour API)")
    p.add_argument("--image", required=True, help="product photo (jpg/png)")
    p.add_argument("--product", required=True, help='product name, e.g. "Ember Mug"')
    p.add_argument("--benefit", required=True, help='main benefit, e.g. "Hot coffee for *3 hours*"')
    p.add_argument("--cta", default="Shop now", help='button text, e.g. "Order now"')
    p.add_argument("--problem", default="", help='opening hook as a problem, e.g. "Coffee *cold* by 9am?"')
    p.add_argument("--proof", default="", help='a TRUE proof line, e.g. "Rated *4.8* by 2,000 buyers"')
    p.add_argument("--offer", default="", help='optional offer on the end card, e.g. "20% off this week"')
    p.add_argument("--music", default="", help="optional music file (mp3/wav) you have the rights to")
    p.add_argument("--format", choices=["both", "story", "singles"], default="both",
                   help="story = one stitched ad, singles = one ad per clip (default both)")
    p.add_argument("--count", type=int, default=3, help=f"number of Magic Hour clips (1-{len(ANGLES)})")
    p.add_argument("--seconds", type=float, default=5, help="length of each clip, default 5")
    p.add_argument("--model", default="ltx-2.5", help="Magic Hour model, default ltx-2.5")
    p.add_argument("--resolution", default="480p", help="360p/480p/720p/1080p, default 480p")
    p.add_argument("--audio", action="store_true", help="ask the model for audio (costs more)")
    p.add_argument("--no-tag", action="store_true", help='hide the "Made with the Magic Hour API" tag')
    p.add_argument("--out", default="ads", help="output folder, default ./ads")
    p.add_argument("--dry-run", action="store_true", help="no API calls; fake the clips to test layout")
    p.add_argument("--yes", action="store_true", help="skip the cost confirmation")
    a = p.parse_args()
    load_dotenv()

    image = Path(a.image)
    if not image.is_file():
        sys.exit(f"Image not found: {image}  (tip: run `dir` / `ls` to check the exact file name)")
    if a.music and not Path(a.music).is_file():
        sys.exit(f"Music file not found: {a.music}")
    angles = ANGLES[: max(1, min(a.count, len(ANGLES)))]
    out = Path(a.out)
    (out / "raw").mkdir(parents=True, exist_ok=True)
    work = out / ".work"
    work.mkdir(exist_ok=True)

    plan = [dict(ang, hook_text=ang["hook"].format(product=a.product, benefit=a.benefit))
            for ang in angles]

    rate = KNOWN_RATES.get((a.model, a.resolution, a.audio))
    est = f"~{rate * a.seconds * len(plan):.0f} credits" if rate else "see magichour.ai/api#api-cost-calculator"
    print(f"\n{len(plan)} Magic Hour clips x {a.seconds:g}s | {a.model} @ {a.resolution} | estimate: {est}")
    for i, s in enumerate(plan, 1):
        print(f"  {i}. {s['key']}")
    if not a.dry_run and not a.yes:
        if input("\nThis spends Magic Hour credits. Continue? [y/N] ").strip().lower() != "y":
            sys.exit("Cancelled.")

    t0 = time.time()
    rows = []

    if a.dry_run:
        print("\nDRY RUN: faking clips locally, no credits used.")
        for i, s in enumerate(plan, 1):
            raw = out / "raw" / f"{i:02d}_{s['key']}.mp4"
            fake_clip(image, raw, a.seconds)
            rows.append({**s, "raw": raw, "credits": 0, "render_s": 0.0, "status": "dry-run"})
    else:
        try:
            from magic_hour import Client
        except ImportError:
            sys.exit("Run: pip install -r requirements.txt")
        key = os.environ.get("MAGIC_HOUR_API_KEY")
        if not key:
            sys.exit("Set MAGIC_HOUR_API_KEY first (get one at https://magichour.ai/developer)")
        client = Client(token=key)

        print("\nUploading photo...")
        uploaded = client.v1.files.upload_file(file=str(image))

        jobs = []  # queue everything first so clips render in parallel
        for i, s in enumerate(plan, 1):
            try:
                job = client.v1.image_to_video.create(
                    assets={"image_file_path": uploaded}, end_seconds=a.seconds,
                    model=a.model, resolution=a.resolution, audio=a.audio,
                    name=f"photo-to-ads {a.product} {s['key']}",
                    style={"prompt": s["prompt"]})
            except Exception as e:  # e.g. 402 insufficient_credits
                print(f"  ! could not queue '{s['key']}': {e}")
                continue
            print(f"  queued {s['key']:<9} id={job.id} credits={job.credits_charged}")
            jobs.append((i, s, job, time.time()))

        for i, s, job, queued_at in jobs:
            dest = out / "raw" / f"{i:02d}_{s['key']}"
            res = client.v1.video_projects.check_result(
                id=job.id, wait_for_completion=True, download_outputs=True,
                download_directory=str(dest))
            took = time.time() - queued_at
            if res.status != "complete" or not res.downloaded_paths:
                print(f"  x {s['key']} failed: {res.status} {getattr(res, 'error', '')}")
                rows.append({**s, "raw": None, "credits": 0, "render_s": took, "status": res.status})
                continue
            credits = getattr(res, "credits_charged", None) or job.credits_charged
            print(f"  done {s['key']:<9} in {took:.0f}s ({credits} credits)")
            rows.append({**s, "raw": Path(res.downloaded_paths[0]), "credits": credits,
                         "render_s": took, "status": "complete"})

    good = [r for r in rows if r["raw"]]
    if not good:
        sys.exit("No clips were generated, so no ads were made.")

    print("\nEditing ads...")
    finished = []
    if a.format in ("both", "story"):
        story = out / "story_ad.mp4"
        build_story([r["raw"] for r in good], story, work, a)
        finished.append(story)
        print(f"  {story}  ({duration(story):.1f}s)")
    if a.format in ("both", "singles"):
        for i, r in enumerate(good, 1):
            final = out / f"ad_{i:02d}_{r['key']}.mp4"
            build_single(r["raw"], final, work, r["hook_text"], a)
            r["file"] = final.name
            finished.append(final)
            print(f"  {final}")

    total_s = time.time() - t0
    contact_sheet(finished, out / "grid.jpg")
    shutil.rmtree(work, ignore_errors=True)

    with open(out / "results.csv", "w", newline="") as f:
        wr = csv.writer(f)
        wr.writerow(["clip", "angle", "single_ad", "model", "resolution", "seconds",
                     "credits", "render_seconds", "status"])
        for i, r in enumerate(rows, 1):
            wr.writerow([i, r["key"], r.get("file", ""), a.model, a.resolution, a.seconds,
                         r["credits"], f"{r['render_s']:.0f}", r["status"]])

    credits = sum(r["credits"] or 0 for r in rows)
    summary = (
        f"# photo-to-ads run\n\n"
        f"- Product: {a.product}\n"
        f"- Input: 1 photo ({image.name})\n"
        f"- Magic Hour clips: {len(good)} x {a.seconds:g}s ({a.model} @ {a.resolution})\n"
        f"- Finished ads: {len(finished)}\n"
        f"- Total credits: {credits}{' (dry run)' if a.dry_run else ''}\n"
        f"- Total time, upload to finished files: {total_s/60:.1f} min\n"
    )
    (out / "summary.md").write_text(summary)
    print("\n" + summary)
    if not a.music:
        print("Tip: ads with sound perform better. Add --music song.mp3 (a track you have rights to).")


if __name__ == "__main__":
    main()
