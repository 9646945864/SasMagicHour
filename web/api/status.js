// GET ?id=<project id>  ->  { status, credits_charged, url, error }
import { handle, getKey, mh, json, HttpError } from "./_mh.js";

export const GET = handle(async (request) => {
  const key = getKey(request);
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!/^[A-Za-z0-9_-]{4,100}$/.test(id)) throw new HttpError(400, "Bad project id.");
  const p = await mh(key, `/v1/video-projects/${id}`);
  return json({
    status: p.status,
    credits_charged: p.credits_charged,
    url: p.downloads?.[0]?.url || null,
    error: p.error?.message || null,
  });
});
