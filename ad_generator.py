#!/usr/bin/env python3
"""
photo-to-ads: turn ONE product photo into several vertical video ads
using the Magic Hour image-to-video API.

  python ad_generator.py --image product.jpg --product "Ember Mug" \
      --benefit "Keeps coffee hot for 3 hours" --cta "Shop at embermug.com"

Add --dry-run to test the whole pipeline for free (no API calls, no credits):
the motion clips are faked with a simple zoom so you can check captions/layout.

Outputs (in --out, default ./ads):
  ad_01_hero.mp4 ...   finished 1080x1920 ads with hook + CTA captions
  raw/                 the raw Magic Hour clips
  results.csv          angle, hook, model, credits, render time per ad
  summary.md           totals you can paste into your post ("6 ads, X credits, Y min")
  grid.jpg             contact sheet of every ad, good for the post thumbnail
"""

import argparse
import csv
import os
import shutil
import subprocess
import sys
import textwrap
import time
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

W, H = 1080, 1920  # vertical 9:16 for TikTok / Reels / Shorts

# Each "angle" = one ad. The motion prompt goes to Magic Hour; the hook is the
# on-screen text for the first seconds. {product} / {benefit} get filled in.
ANGLES = [
    {
        "key": "hero",
        "prompt": "Slow, smooth camera push-in toward the product. Soft studio lighting, "
                  "clean background. Keep the product's shape, colors, logo and packaging "
                  "exactly the same. No added text.",
        "hook": "Meet {product}.",
    },
    {
        "key": "benefit",
        "prompt": "Camera slowly orbits partway around the product on a turntable. "
                  "Premium commercial look, gentle reflections. Keep the product identical. "
                  "No added text.",
        "hook": "{benefit}",
    },
    {
        "key": "lifestyle",
        "prompt": "The product sits in a bright, cozy real-life setting with warm morning "
                  "sunlight moving slowly across it, subtle background depth of field. "
                  "Keep the product identical. No added text.",
        "hook": "Your new everyday favorite.",
    },
    {
        "key": "reveal",
        "prompt": "Dramatic reveal: the scene starts dark, then a sweep of light moves "
                  "across and reveals the product. Cinematic, high contrast. Keep the "
                  "product identical. No added text.",
        "hook": "You didn't know you needed this.",
    },
    {
        "key": "detail",
        "prompt": "Macro close-up, camera glides slowly across the product's surface and "
                  "details, shallow depth of field. Keep the product identical. No added text.",
        "hook": "Look closer.",
    },
    {
        "key": "energy",
        "prompt": "Energetic, fast but smooth camera move toward the product with subtle "
                  "floating light particles, bold advertising style. Keep the product "
                  "identical. No added text.",
        "hook": "POV: you finally found it.",
    },
]

# Rough credits/second for the cost estimate shown before anything is charged.
# Source: Magic Hour starter recipes (ltx-2.5, 480p, no audio = 24 credits/sec).
# Other models: check https://magichour.ai/api#api-cost-calculator
KNOWN_RATES = {("ltx-2.5", "480p", False): 24}


# ---------------------------------------------------------------- helpers

def ffmpeg_bin() -> str:
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    try:
        import imageio_ffmpeg  # pip install imageio-ffmpeg (bundles ffmpeg)
        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError:
        sys.exit("ffmpeg not found. Run: pip install imageio-ffmpeg")


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stderr[-2000:])
        raise RuntimeError("ffmpeg failed")


def load_font(size: int):
    candidates = [
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",   # macOS
        "/Library/Fonts/Arial Bold.ttf",
        "C:/Windows/Fonts/arialbd.ttf",                         # Windows
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",  # Linux
    ]
    for c in candidates:
        if Path(c).exists():
            return ImageFont.truetype(c, size)
    return ImageFont.load_default(size=size)


def text_card(text: str, path: Path, size: int, y: int, box: bool = True, small: bool = False):
    """Transparent 1080x1920 PNG with centered, wrapped text (used as an overlay)."""
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    font = load_font(size)
    lines = textwrap.wrap(text, width=18 if not small else 40) or [""]
    line_h = int(size * 1.2)
    block_h = line_h * len(lines)
    widths = [d.textlength(l, font=font) for l in lines]
    if box:
        pad = 36
        bw = max(widths) + pad * 2
        d.rounded_rectangle(
            [(W - bw) / 2, y - pad, (W + bw) / 2, y + block_h + pad - int(size * 0.2)],
            radius=28, fill=(0, 0, 0, 165))
    for i, (l, w) in enumerate(zip(lines, widths)):
        d.text(((W - w) / 2, y + i * line_h), l, font=font, fill=(255, 255, 255, 255),
               stroke_width=0 if box else 3, stroke_fill=(0, 0, 0, 200))
    img.save(path)


def finish_ad(raw: Path, out: Path, hook: str, cta: str, workdir: Path, seconds: float):
    """Scale/crop the raw clip to 9:16 and burn in hook (start) + CTA (end)."""
    hook_png, cta_png, tag_png = workdir / f"{out.stem}_hook.png", workdir / f"{out.stem}_cta.png", workdir / f"{out.stem}_tag.png"
    text_card(hook, hook_png, 84, 170)
    text_card(cta, cta_png, 72, 1580)
    text_card("Made with the Magic Hour API", tag_png, 30, 1820, box=False, small=True)
    hook_end = min(2.8, seconds * 0.55)
    cta_start = max(hook_end, seconds - 2.2)
    fc = (
        f"[0:v]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},setsar=1[v0];"
        f"[v0][1:v]overlay=0:0:enable='between(t,0,{hook_end:.2f})'[v1];"
        f"[v1][2:v]overlay=0:0:enable='gte(t,{cta_start:.2f})'[v2];"
        f"[v2][3:v]overlay=0:0[v]"
    )
    run([ffmpeg_bin(), "-y", "-i", str(raw), "-i", str(hook_png), "-i", str(cta_png),
         "-i", str(tag_png), "-filter_complex", fc, "-map", "[v]", "-map", "0:a?",
         "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-movflags", "+faststart", str(out)])


def fake_clip(image: Path, out: Path, seconds: float):
    """Dry-run stand-in for a Magic Hour clip: a slow zoom on the photo (free)."""
    frames = int(seconds * 30)
    run([ffmpeg_bin(), "-y", "-loop", "1", "-i", str(image), "-vf",
         f"scale=1440:2560:force_original_aspect_ratio=increase,crop=1440:2560,"
         f"zoompan=z='1+0.15*on/{frames}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':"
         f"d={frames}:s={W}x{H}:fps=30",
         "-t", str(seconds), "-pix_fmt", "yuv420p", str(out)])


def contact_sheet(videos, out: Path):
    thumbs = []
    for v in videos:
        png = v.with_suffix(".thumb.png")
        run([ffmpeg_bin(), "-y", "-ss", "1.0", "-i", str(v), "-frames:v", "1",
             "-vf", "scale=360:640", str(png)])
        thumbs.append(Image.open(png))
    cols = min(3, len(thumbs))
    rows = (len(thumbs) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * 360 + (cols + 1) * 12, rows * 640 + (rows + 1) * 12), (18, 18, 18))
    for i, t in enumerate(thumbs):
        r, c = divmod(i, cols)
        sheet.paste(t, (12 + c * 372, 12 + r * 652))
    sheet.save(out, quality=90)
    for v in videos:
        v.with_suffix(".thumb.png").unlink(missing_ok=True)


def load_dotenv():
    """Read MAGIC_HOUR_API_KEY from a local .env file if one exists (no extra package needed)."""
    env = Path(".env")
    if env.is_file():
        for line in env.read_text().splitlines():
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


# ---------------------------------------------------------------- main

def main():
    p = argparse.ArgumentParser(description="One product photo -> several video ads (Magic Hour API)")
    p.add_argument("--image", required=True, help="product photo (jpg/png)")
    p.add_argument("--product", required=True, help='product name, e.g. "Ember Mug"')
    p.add_argument("--benefit", required=True, help='main benefit, e.g. "Keeps coffee hot for 3 hours"')
    p.add_argument("--cta", default="Shop now", help='call to action, e.g. "Order at mystore.com"')
    p.add_argument("--count", type=int, default=3, help=f"number of ads (1-{len(ANGLES)}), default 3")
    p.add_argument("--seconds", type=float, default=5, help="length of each clip, default 5")
    p.add_argument("--model", default="ltx-2.5", help="Magic Hour model, default ltx-2.5")
    p.add_argument("--resolution", default="480p", help="360p/480p/720p/1080p, default 480p")
    p.add_argument("--audio", action="store_true", help="ask the model for audio (costs more)")
    p.add_argument("--out", default="ads", help="output folder, default ./ads")
    p.add_argument("--dry-run", action="store_true", help="no API calls; fake the clips to test layout")
    p.add_argument("--yes", action="store_true", help="skip the cost confirmation")
    a = p.parse_args()
    load_dotenv()

    image = Path(a.image)
    if not image.is_file():
        sys.exit(f"Image not found: {image}")
    angles = ANGLES[: max(1, min(a.count, len(ANGLES)))]
    out = Path(a.out)
    (out / "raw").mkdir(parents=True, exist_ok=True)
    work = out / ".work"
    work.mkdir(exist_ok=True)

    plan = [dict(ang, hook_text=ang["hook"].format(product=a.product, benefit=a.benefit))
            for ang in angles]

    rate = KNOWN_RATES.get((a.model, a.resolution, a.audio))
    est = f"~{rate * a.seconds * len(plan):.0f} credits" if rate else "see magichour.ai/api#api-cost-calculator"
    print(f"\n{len(plan)} ads x {a.seconds:g}s | model {a.model} @ {a.resolution} | estimate: {est}")
    for i, s in enumerate(plan, 1):
        print(f"  {i}. {s['key']:<9} hook: {s['hook_text']}")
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

        # Queue every job first so they render in parallel on Magic Hour's side.
        jobs = []
        for i, s in enumerate(plan, 1):
            try:
                job = client.v1.image_to_video.create(
                    assets={"image_file_path": uploaded},
                    end_seconds=a.seconds,
                    model=a.model,
                    resolution=a.resolution,
                    audio=a.audio,
                    name=f"photo-to-ads {a.product} {s['key']}",
                    style={"prompt": s["prompt"]},
                )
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

    print("\nAdding captions...")
    finished = []
    for i, r in enumerate(rows, 1):
        if not r["raw"]:
            continue
        final = out / f"ad_{i:02d}_{r['key']}.mp4"
        finish_ad(r["raw"], final, r["hook_text"], a.cta, work, a.seconds)
        r["file"] = final.name
        finished.append(final)
        print(f"  {final}")

    total_s = time.time() - t0
    if finished:
        contact_sheet(finished, out / "grid.jpg")
    shutil.rmtree(work, ignore_errors=True)

    with open(out / "results.csv", "w", newline="") as f:
        wr = csv.writer(f)
        wr.writerow(["ad", "angle", "hook", "model", "resolution", "seconds", "credits", "render_seconds", "status"])
        for i, r in enumerate(rows, 1):
            wr.writerow([r.get("file", ""), r["key"], r["hook_text"], a.model, a.resolution,
                         a.seconds, r["credits"], f"{r['render_s']:.0f}", r["status"]])

    credits = sum(r["credits"] or 0 for r in rows)
    summary = (
        f"# photo-to-ads run\n\n"
        f"- Product: {a.product}\n"
        f"- Input: 1 photo ({image.name})\n"
        f"- Output: {len(finished)} vertical ads, {a.seconds:g}s each\n"
        f"- Model: {a.model} @ {a.resolution}{' + audio' if a.audio else ''}\n"
        f"- Total credits: {credits}{' (dry run)' if a.dry_run else ''}\n"
        f"- Total time, upload to finished files: {total_s/60:.1f} min\n"
    )
    (out / "summary.md").write_text(summary)
    print("\n" + summary)


if __name__ == "__main__":
    main()
