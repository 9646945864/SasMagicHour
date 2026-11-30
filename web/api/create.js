// POST  ->  { id, credits_charged }
// Starts one Magic Hour job. `type` picks which:
//   "i2v"  (default)  { file_path, prompt, seconds, model, resolution, name }   image-to-video scene
//   "edit"            { file_path, prompt, name }                                AI Image Editor: make the presenter photo
//   "ugc"             { file_path | image_url, script, seconds, model, resolution, name }   AI UGC Ad: presenter speaks the script
import { route, getKey, mh, readJson, uploadBytes, allowedMediaUrl, HttpError } from "./_mh.js";

const MODELS = new Set(["ltx-2.5", "minimax-h3", "kling-3.0", "kling-4.0", "seedance-2.0",
  "seedance-2.0-fast", "wan-3.0", "default"]);
const UGC_MODELS = new Set(["ltx-2.5", "kling-3.0", "veo3.1"]);
const RESOLUTIONS = new Set(["360p", "480p", "720p", "1080p"]);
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
      if (!b.file_path) throw new HttpError(400, "Missing uploaded photo.");
      const job = await mh(key, "/v1/ai-image-editor", {
        method: "POST",
        body: {
          name, image_count: 1, aspect_ratio: "9:16", resolution: "1k",
          style: { prompt: clip(b.prompt, 3000) },
          assets: { image_file_paths: [b.file_path] },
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

    if (!b.file_path) throw new HttpError(400, "Missing uploaded photo.");
    const model = MODELS.has(b.model) ? b.model : "ltx-2.5";
    const seconds = Math.min(Math.max(Number(b.seconds) || 5, 3), 10);
    const job = await mh(key, "/v1/image-to-video", {
      method: "POST",
      body: {
        name,
        end_seconds: seconds,
        model,
        resolution,
        audio: false,
        style: { prompt: clip(b.prompt, 2000) },
        assets: { image_file_path: b.file_path },
      },
    });
    return { id: job.id, credits_charged: job.credits_charged };
  },
});
