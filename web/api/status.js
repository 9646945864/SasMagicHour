// GET ?id=<project id>[&type=image]  ->  { status, credits_charged, url, error }
// type=image checks an AI Image Editor job; otherwise a video job (scenes and UGC clips).
import { route, getKey, mh, query, HttpError } from "./_mh.js";

export default route({
  GET: async (req) => {
    const key = getKey(req);
    const q = query(req);
    const id = q.get("id") || "";
    if (!/^[A-Za-z0-9_-]{4,100}$/.test(id)) throw new HttpError(400, "Bad project id.");
    const kind = q.get("type") === "image" ? "image-projects" : "video-projects";
    const p = await mh(key, `/v1/${kind}/${id}`);
    return {
      status: p.status,
      credits_charged: p.credits_charged,
      url: p.downloads?.[0]?.url || null,
      error: p.error?.message || null,
    };
  },
});
