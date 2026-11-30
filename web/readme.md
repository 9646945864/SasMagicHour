# Photo to Ads (web app)

Drop one product photo, describe the product, paste **your own** [Magic Hour API](https://magichour.ai/api) key, and get a vertical video ad in your browser:

**problem hook → benefit → proof → end card with offer and button**, stitched from AI-generated clips, plus each raw clip.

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
3. Redeploy. Vercel serves `index.html` and turns `api/*.js` into functions automatically.

### AI form filling (optional)

The **✨ Fill everything for me** button can look at the visitor's photo with Google Gemini and write the product name, hooks, benefits, button, and scenes. It never writes proof lines or offers, because those have to be true. This uses **your** Gemini key, so visitors don't need one.

1. Get a key at [Google AI Studio](https://aistudio.google.com/apikey).
2. In Vercel → your project → **Settings → Environment Variables**, add `GEMINI_API_KEY` with your key, then redeploy.
3. Set a spending limit for the key in Google AI Studio. The per-visitor cap below is kept in memory, so it resets when Vercel restarts the function.

| Variable | Default | What it does |
|---|---|---|
| `GEMINI_API_KEY` | none | turns AI form filling on |
| `GEMINI_MODEL` | `gemini-3.8-flash` | any Gemini model that reads images |
| `SUGGEST_LIMIT` | `5` | AI fills per visitor per day |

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
| `index.html` | the whole UI plus the in-browser video editor |
| `api/_mh.js` | shared Magic Hour helpers and error messages |
| `api/upload.js` | uploads the photo to Magic Hour |
| `api/create.js` | starts one image-to-video job |
| `api/status.js` | checks a job and returns the download URL |
| `api/video.js` | serves finished clips from this site so the browser can edit them |
| `api/suggest.js` | asks Gemini to fill in the form from the photo (uses `GEMINI_API_KEY`) |
| `dev.mjs` | local server, with an optional fake Magic Hour backend |
| `vercel.json` | gives the functions up to 60 seconds |

Built with the [Magic Hour API](https://magichour.ai/api) · MIT license
