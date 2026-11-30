# photo-to-ads

**Turn one product photo into a set of vertical video ads, using the [Magic Hour API](https://magichour.ai/api).**

Small businesses need video ads for TikTok, Reels, and Shorts, but most can't pay an editor for every product. This script takes one photo and makes:

- **One story ad (12 to 20s):** problem hook, benefit, proof, then an end card with your offer and a call-to-action button, stitched from several Magic Hour clips with smooth transitions
- **Short single-scene ads**, one per camera style

Captions are big, animated, and highlight key words in yellow. The script logs exactly what each clip cost.

![Example output](examples/dry_run_grid.jpg)
*Free test run (`--dry-run`) on a sample photo. In a real run, Magic Hour generates the camera motion.*

<!-- After your first real run, replace the image above with your real grid.jpg and add your numbers:
     "1 photo → 6 ads in X minutes for Y credits" -->

## How it works

1. Uploads your photo once to Magic Hour
2. Queues one **image-to-video** job per ad style, all at the same time, so they render in parallel
3. Downloads each clip when it's ready
4. Crops to 9:16, stitches the story ad, adds animated captions, end card, and music locally with ffmpeg (free, no extra credits)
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
python ad_generator.py --image product.jpg --product "Ember Mug" \
  --problem "Is your coffee *cold* by 9am?" \
  --benefit "Hot coffee for *3 hours*" \
  --proof "Rated *4.8* by 2,000 buyers" \
  --offer "20% off this week" --cta "Shop now" \
  --music song.mp3 --count 3
```

Wrap words in `*stars*` to highlight them in yellow. Numbers are highlighted automatically. Only use a `--proof` line that's actually true.

| Option | Default | What it does |
|---|---|---|
| `--problem` | — | opening hook phrased as the customer's problem |
| `--proof` | — | a true proof line (rating, reviews, a fact) |
| `--offer` | — | offer shown on the end card |
| `--music` | — | music file you have the rights to (ads with sound do better) |
| `--format` | both | `story`, `singles`, or `both` |
| `--no-tag` | off | hide the "Made with the Magic Hour API" tag |
| `--count` | 3 | number of Magic Hour clips (1 to 6) |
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
  story_ad.mp4         the full story ad
  ad_01_hero.mp4 ...   short single-scene ads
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
