// POST  ->  { id, credits_charged }
// Starts one Magic Hour job. `type` picks which:
//   "i2v"  (default)  { file_path, prompt, seconds, model, resolution, name, end_frame }   image-to-video scene
//   "edit"            { file_path, prompt, name }                                AI Image Editor: make the presenter photo
//   "ugc"             { file_path | image_url, script, seconds, model, resolution }   AI UGC Ad: presenter speaks the script
//   "voice"           { text, voice }                                            AI Voice Generator: voiceover
//   "music"           { prompt, seconds }                                        AI Music Generator: instrumental track
import { route, getKey, mh, readJson, uploadBytes, allowedMediaUrl, HttpError } from "./_mh.js";

const MODELS = new Set(["ltx-2.5", "minimax-h3", "kling-3.0", "kling-4.0", "seedance-2.0",
  "seedance-2.0-fast", "wan-3.0", "default"]);
const UGC_MODELS = new Set(["ltx-2.5", "kling-3.0", "veo3.1"]);
const RESOLUTIONS = new Set(["360p", "480p", "720p", "1080p"]);
// Which models accept a last frame (assets.end_image_file_path), and at which resolutions (Magic Hour docs).
const END_FRAME = {
  "ltx-2.5": ["480p", "720p", "1080p"], "minimax-h3": ["480p", "720p", "1080p"], "kling-3.0": ["720p", "1080p"],
  "kling-4.0": ["720p", "1080p"], "seedance-2.0": ["480p", "720p", "1080p"], "seedance-2.0-fast": ["480p", "720p"],
  "wan-3.0": ["480p", "720p", "1080p"],
};
const clip = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);

// The UGC endpoint needs a stored image. A finished Image Editor result is a Magic Hour
// download URL, so copy it into Magic Hour storage first.
async function storedImage(key, b) {
  if (b.file_path) return b.file_path;
  let u;
  try { u = new URL(b.image_url || ""); } catch { throw new HttpError(400, "Missing presenter image."); }
  if (!allowedMediaUrl(u)) throw new HttpError(403, "Only Magic Hour image URLs are allowed.");
  const r = await fetch(u);
  if (!r.ok) throw new HttpError(502, `Couldn't fetch the presenter image (${r.status}).`);
  const type = r.headers.get("content-type") || "";
  const ext = /png/.test(type) ? "png" : /webp/.test(type) ? "webp" : "jpg";
  return uploadBytes(key, Buffer.from(await r.arrayBuffer()), ext);
}

export default route({
  POST: async (req) => {
    const key = getKey(req);
    const b = await readJson(req);
    const name = clip(b.name || "photo-to-ads", 100);
    const resolution = RESOLUTIONS.has(b.resolution) ? b.resolution : "480p";

    if (b.type === "edit") {
      // one or more product photos (the editor accepts up to 10); more angles = a more accurate product
      const paths = (Array.isArray(b.file_paths) ? b.file_paths : [b.file_path]).filter((p) => typeof p === "string" && p).slice(0, 4);
      if (!paths.length) throw new HttpError(400, "Missing uploaded photo.");
      const job = await mh(key, "/v1/ai-image-editor", {
        method: "POST",
        body: {
          name, image_count: 1, aspect_ratio: "9:16", resolution: "1k",
          style: { prompt: clip(b.prompt, 3000) },
          assets: { image_file_paths: paths },
        },
      });
      return { id: job.id, credits_charged: job.credits_charged };
    }

    if (b.type === "ugc") {
      const script = clip(b.script, 400);
      if (!script) throw new HttpError(400, "Write what the presenter should say.");
      const model = UGC_MODELS.has(b.model) ? b.model : "ltx-2.5";
      // whole seconds; kling-3.0 needs at least 3, keep it short for an ad opener
      const seconds = Math.round(Math.min(Math.max(Number(b.seconds) || 5, 3), 10));
      // note: this endpoint rejects unknown fields, and unlike the others it has no `name`
      const job = await mh(key, "/v1/ai-ugc-ad", {
        method: "POST",
        body: { script, end_seconds: seconds, model, resolution: resolution === "360p" ? "480p" : resolution,
          assets: { image_file_path: await storedImage(key, b) } },
      });
      return { id: job.id, credits_charged: job.credits_charged };
    }

    if (b.type === "voice") {
      const text = clip(b.text, 1000);
      if (!text) throw new HttpError(400, "Write what the voiceover should say.");
      // only Magic Hour's regular voices (cv-0001...). Celebrity voices are refused: impersonation in an ad.
      if (!/^cv-\d{3,5}$/.test(String(b.voice || ""))) throw new HttpError(400, "Pick a voice from the list.");
      const job = await mh(key, "/v1/ai-voice-generator", {
        method: "POST",
        body: { name, style: { prompt: text, voice_name: b.voice, language: "auto" } },
      });
      return { id: job.id, credits_charged: job.credits_charged };
    }

    if (b.type === "music") {
      const seconds = Math.round(Math.min(Math.max(Number(b.seconds) || 20, 15), 60));   // 1 credit per second
      const job = await mh(key, "/v1/ai-music-generator", {
        method: "POST",
        body: { name, duration: seconds, style: { prompt: clip(b.prompt, 500) || "upbeat modern instrumental for a product ad", instrumental: true } },
      });
      return { id: job.id, credits_charged: job.credits_charged };
    }

    if (!b.file_path) throw new HttpError(400, "Missing uploaded photo.");
    const model = MODELS.has(b.model) ? b.model : "ltx-2.5";
    const seconds = Math.min(Math.max(Number(b.seconds) || 5, 3), 10);
    const assets = { image_file_path: b.file_path };
    // ending on the same photo stops the AI drifting to sides of the product it has never seen
    if (b.end_frame && END_FRAME[model]?.includes(resolution)) assets.end_image_file_path = b.file_path;
    const job = await mh(key, "/v1/image-to-video", {
      method: "POST",
      body: {
        name,
        end_seconds: seconds,
        model,
        resolution,
        audio: false,
        style: { prompt: clip(b.prompt, 2000) },
        assets,
      },
    });
    return { id: job.id, credits_charged: job.credits_charged, end_frame: !!assets.end_image_file_path };
  },
});
