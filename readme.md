# photo-to-ads

**Turn one product photo into a set of vertical video ads, using the [Magic Hour API](https://magichour.ai/api).**

Small businesses need video ads for TikTok, Reels, and Shorts, but most can't pay an editor for every product. This script takes one photo and makes several 9:16 ads. Each ad gets a different camera style, a hook caption, and your call to action, and the script logs exactly what each one cost.

![Example output](examples/dry_run_grid.jpg)
*Free test run (`--dry-run`) on a sample photo. In a real run, Magic Hour generates the camera motion.*

<!-- After your first real run, replace the image above with your real grid.jpg and add your numbers:
     "1 photo → 6 ads in X minutes for Y credits" -->

## How it works

1. Uploads your photo once to Magic Hour
2. Queues one **image-to-video** job per ad style, all at the same time, so they render in parallel
3. Downloads each clip when it's ready
4. Crops to 9:16 and adds the captions locally with ffmpeg (free, no extra credits)
5. Writes `results.csv` and `summary.md` with the credits and time for every ad

Ad styles: **hero** (slow push-in), **benefit** (orbit), **lifestyle** (real-life setting), **reveal** (light sweep), **detail** (macro), **energy** (fast and bold).

## Setup

You need Python 3.9+.

```bash
git clone https://github.com/YOUR_USERNAME/photo-to-ads.git
cd photo-to-ads
pip install -r requirements.txt
```

Get a free API key at **https://magichour.ai/developer** (new accounts get free credits), then copy `.env.example` to `.env` and paste your key:

```
MAGIC_HOUR_API_KEY=your_key_here
```

## Usage

**1. Free test** (no API calls, no credits):

```bash
python ad_generator.py --image examples/sample_product.jpg --product "Juniper Cold Brew" \
  --benefit "Smooth coffee, zero bitterness" --cta "Order at juniper.co" --dry-run
```

**2. Real run** (shows the cost estimate and asks before spending credits):

```bash
python ad_generator.py --image product.jpg --product "Your Product" \
  --benefit "Your main benefit" --cta "Order at yoursite.com" --count 3
```

| Option | Default | What it does |
|---|---|---|
| `--count` | 3 | number of ads (1 to 6) |
| `--seconds` | 5 | length of each clip |
| `--model` | ltx-2.5 | any Magic Hour image-to-video model |
| `--resolution` | 480p | 360p / 480p / 720p / 1080p |
| `--audio` | off | ask the model for sound (costs more) |
| `--out` | ads | output folder |
| `--yes` | off | skip the cost confirmation |

**Cost:** `ltx-2.5` at 480p with no audio is about 24 credits per second, so 3 ads × 5s ≈ 360 credits. Other models cost more or less; see the [pricing calculator](https://magichour.ai/api#api-cost-calculator).

## Output

```
ads/
  ad_01_hero.mp4 ...   finished 1080x1920 ads
  grid.jpg             every ad side by side
  results.csv          hook, model, credits, render time per ad
  summary.md           totals for the whole run
  raw/                 untouched Magic Hour clips
```

## Customize

Edit the `ANGLES` list at the top of `ad_generator.py` to change the camera prompts or hook text. `{product}` and `{benefit}` get filled in automatically.

Tips:
- Use a clear photo with the product centered, ideally on a plain background.
- Keep `--benefit` short (3 to 6 words) so the caption fits.

## Built with

- [Magic Hour API](https://magichour.ai/api): image-to-video ([docs](https://docs.magichour.ai))
- Pillow and ffmpeg for captions

## License

MIT
