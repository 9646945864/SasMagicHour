// GET ?id=<project id>  ->  { status, credits_charged, url, error }
import { route, getKey, mh, query, HttpError } from "./_mh.js";

export default route({
  GET: async (req) => {
    const key = getKey(req);
    const id = query(req).get("id") || "";
    if (!/^[A-Za-z0-9_-]{4,100}$/.test(id)) throw new HttpError(400, "Bad project id.");
    const p = await mh(key, `/v1/video-projects/${id}`);
    return {
      status: p.status,
      credits_charged: p.credits_charged,
      url: p.downloads?.[0]?.url || null,
      error: p.error?.message || null,
    };
  },
});
