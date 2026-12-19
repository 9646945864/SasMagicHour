# AdLab (web app)

Three pages, all using the visitor's own [Magic Hour API](https://magichour.ai/api) key:

| Page | File | What it is |
|---|---|---|
| `/` | `index.html` | homepage with links to both tools |
| `/ads` | `ads.html` | **Photo to Ads**: one product photo becomes several vertical video ads (below) |
| `/compare` | `compare.html` | **Model Arena**: the same photo and prompt on several video models at once, compared on cost, speed and quality |

## Model Arena

Pick up to all 15 Magic Hour image-to-video models, a shot (or your own prompt), a resolution and a length. Every model gets the same photo and prompt at the same moment, so the results are comparable.

- **Cost:** a list-price estimate before you run (rates from Magic Hour's [models and credit costs](https://docs.magichour.ai/api-reference/models)), then the real charge read from each finished clip. The leaderboard compares models as credits per 5 seconds, because some models can't make every length (Veo: 4, 6 or 8 s; Kling 2.6: 5 or 10 s), and the closest length is used.
- **Speed:** time from sending to a finished clip, including Magic Hour's queue.
- **Quality:** you rate each clip 1 to 5 for product accuracy, motion and how ready it is to use as an ad. Average 4 or more is **Good for ads**, 3 to 3.9 **Usable**, under 3 **Not good**; a model that fails half its clips or more is **Unreliable**.

Results are kept in the browser (localStorage), never on the server, and can be downloaded as CSV. Clips are not kept: use **Save video** under a clip before leaving the page. Model prices and limits live in `api/_models.js`; update it when Magic Hour changes them.

## Photo to Ads

Drop one photo, describe what you sell, paste **your own** [Magic Hour API](https://magichour.ai/api) key, and get several vertical video ads in your browser:

- **One story ad:** problem hook → benefit → proof → end card with offer and button, stitched from all the AI-generated clips
- **One short ad per scene** (on by default): that scene's clip with its own hook, benefit, and the end card. These cost no extra credits, so 3 scenes give you 4 ads.
- Each raw clip

**Talking presenter (optional, extra credits):** the ad can open with a person saying your hook out loud, made with Magic Hour's [AI UGC Ad Generator](https://docs.magichour.ai/api-reference/video-projects/ai-ugc-ad-generator). Either Magic Hour's AI Image Editor creates a person with your product from your photo, or you upload your own photo of a person. Gemini (if set up) drafts the script. The presenter is kept at normal speed, their voice is recorded into the ad, and their words become the captions. Don't have an AI presenter claim personal experience ("I've used this for a year"): that's a fake testimonial.

**Sound:** an optional AI voiceover (Magic Hour AI Voice Generator; only its regular voices, since celebrity voices in an ad would be impersonation), background music (Magic Hour AI Music Generator, about 1 credit per second, or your own track), volume sliders for voiceover, presenter and music, and music that automatically dips while someone talks. The voiceover is written **one line per scene**: each line is recorded separately and starts with its own scene, the captions show the same words as they're spoken, and the last line plays on the end card. It starts after a talking presenter, and a line that runs long pushes the next one back instead of overlapping.

**Up to 4 photos:** add more angles (side, back, close-up, in use). By default scene 1 uses photo 1, scene 2 uses photo 2 and so on, and you can pick the photo for each scene. Each photo is uploaded once, and the talking presenter's AI image sees up to 3 of them. More real angles means the AI has to invent less.

**Keep it accurate (on by default, LTX 2.5 only):** each scene clip starts *and ends* on your photo (Magic Hour's `end_image_file_path`; other models barely move when both frames match, so it's skipped for them), so the AI can't wander off and invent parts it can't see, like the back of a chair.

Two editing styles, both done in the browser at no extra cost:
- **Punchy** (default): captions pop in 1 to 3 words at a time, clips play 1.25× faster, jump-cut zoom punches every ~1.3 s, hard cuts with a zoom and flash, and an end card that bounces in with a pulsing button
- **Smooth**: calm crossfades and full-sentence captions

Works for three kinds of business, each with its own camera moves, wording, and buttons:

| Type | Upload | Example moves |
|---|---|---|
| **Product** | a photo of the item | gentle turn, small camera arc, drop-in, close-up (moves stay small, so the AI never has to make up the back of the product) |
| **Service** | a photo of your work, team, or a before/after | bring the scene to life, light sweep, camera arc |
| **Website / app** | a screenshot | slow push-in, gentle scroll, 3D tilt (prompts tell the AI not to change any on-screen text) |

AI video models can still blur or garble small text, so for websites use big, simple screens and the "Slow push-in" scene.

No key? Click **Free demo** to preview the layout without the AI motion. Get a key with free credits at https://magichour.ai/developer.

## How it works

```
browser                         /api (Vercel functions)          Magic Hour API
-------                         -----------------------          --------------
photo (shrunk to 1536px)  --->  upload.js  --- upload-urls ---> signed upload URL, PUT photo
prompts per scene         --->  create.js  --- image-to-video -> job id + credits
poll every 4s             --->  status.js  --- video-projects -> status + download URL
download clip             --->  video.js   (proxy, magichour.ai only)
edit on <canvas>: crossfades, animated captions, end card -> MediaRecorder -> MP4/WEBM download
```

- The visitor's API key is sent only to these functions, which pass it to Magic Hour for that one request. It's never stored or logged.
- Each visitor pays for their own generations with their own credits.
- Video editing happens in the browser, so the server never processes video.

## Deploy on Vercel

This folder is the whole app (no build step, no dependencies).

1. Put this folder in your GitHub repo as `web/`.
2. In Vercel → your project → **Settings → Build and Deployment → Root Directory**, set it to `web`, then save.
3. Redeploy. Vercel serves the pages (`cleanUrls` turns `ads.html` into `/ads`) and turns `api/*.js` into functions automatically.

### AI form filling (optional)

The **Fill everything for me** button can look at the visitor's photo with Google Gemini and write the product name, hooks, benefits, button, and scenes. It never writes proof lines or offers, because those have to be true. This uses **your** Gemini key, so visitors don't need one.

1. Get a key at [Google AI Studio](https://aistudio.google.com/apikey).
2. In Vercel → your project → **Settings → Environment Variables**, add `GEMINI_API_KEY` with your key, then redeploy.
3. Set a spending limit for the key in Google AI Studio. The per-visitor cap below is kept in memory, so it resets when Vercel restarts the function.

| Variable | Default | What it does |
|---|---|---|
| `GEMINI_API_KEY` | none | turns AI form filling on |
| `GEMINI_MODEL` | `gemini-3.8-flash` | any Gemini model that reads images |
| `SUGGEST_LIMIT` | `5` | AI fills per visitor per day |
| `SUGGEST_TOTAL` | `200` | AI fills per day for everyone together, per server instance |

Without a key, the button still works with the built-in ideas.

## Run locally

Needs Node 18+.

```bash
node dev.mjs                  # real Magic Hour API, open http://localhost:3000
MH_MOCK=1 node dev.mjs        # fake Magic Hour backend: test the whole flow with no key or credits (needs ffmpeg)
```

On Windows PowerShell, use `$env:MH_MOCK=1; node dev.mjs` for mock mode.

## Files

| File | What it does |
|---|---|
| `index.html` | homepage |
| `ads.html` | Photo to Ads: the whole UI plus the in-browser video editor |
| `compare.html` | Model Arena: runs the comparison, rating and leaderboard |
| `site.css` | shared look for the homepage and Model Arena |
| `api/_mh.js` | shared Magic Hour helpers and error messages |
| `api/_models.js` | every video model's credit rates, allowed lengths and end-frame support |
| `api/models.js` | serves that model list to the pages |
| `api/account.js` | the pasted key's plan and credits (never the email), so the pages can say what it can run |
| `account.js` | shows that on both pages and works out which models are blocked |
| `api/upload.js` | uploads the photo to Magic Hour |
| `api/create.js` | starts one Magic Hour job: image-to-video scene, AI Image Editor (presenter photo), AI UGC Ad (talking presenter), AI Voice Generator (voiceover), or AI Music Generator |
| `api/status.js` | checks a video, image or audio job and returns the download URL |
| `api/voices.js` | lists Magic Hour's regular voiceover voices (no celebrity voices) |
| `api/video.js` | serves finished clips from this site so the browser can edit them |
| `api/suggest.js` | asks Gemini to fill in the form from the photo (uses `GEMINI_API_KEY`) |
| `dev.mjs` | local server, with an optional fake Magic Hour backend |
| `vercel.json` | clean page URLs, up to 60 seconds for functions, and the security headers |

Built with the [Magic Hour API](https://magichour.ai/api) · MIT license
