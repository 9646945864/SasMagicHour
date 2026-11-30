// POST { file_path, prompt, seconds, model, resolution, name }  ->  { id, credits_charged }
// Starts one Magic Hour image-to-video job.
import { route, getKey, mh, readJson, HttpError } from "./_mh.js";

const MODELS = new Set(["ltx-2.5", "minimax-h3", "kling-3.0", "kling-4.0", "seedance-2.0",
  "seedance-2.0-fast", "wan-3.0", "default"]);
const RESOLUTIONS = new Set(["360p", "480p", "720p", "1080p"]);

export default route({
  POST: async (req) => {
    const key = getKey(req);
    const b = await readJson(req);
    if (!b.file_path) throw new HttpError(400, "Missing uploaded photo.");
    const model = MODELS.has(b.model) ? b.model : "ltx-2.5";
    const resolution = RESOLUTIONS.has(b.resolution) ? b.resolution : "480p";
    const seconds = Math.min(Math.max(Number(b.seconds) || 5, 3), 10);

    const job = await mh(key, "/v1/image-to-video", {
      method: "POST",
      body: {
        name: String(b.name || "photo-to-ads").slice(0, 100),
        end_seconds: seconds,
        model,
        resolution,
        audio: false,
        style: { prompt: String(b.prompt || "").slice(0, 2000) },
        assets: { image_file_path: b.file_path },
      },
    });
    return { id: job.id, credits_charged: job.credits_charged };
  },
});
