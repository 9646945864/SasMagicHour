// GET ?url=<magic hour download url>  ->  the video bytes, served from this site.
// Lets the browser edit the clip on a <canvas> even if Magic Hour's CDN doesn't send CORS
// headers. Only Magic Hour hosts are allowed, so this can't be used as an open proxy.
import { handle, HttpError } from "./_mh.js";

function allowed(u) {
  if (process.env.MH_MOCK && (u.hostname === "localhost" || u.hostname === "127.0.0.1")) return true;
  return u.protocol === "https:" &&
    (u.hostname === "magichour.ai" || u.hostname.endsWith(".magichour.ai"));
}

export const GET = handle(async (request) => {
  const raw = new URL(request.url).searchParams.get("url") || "";
  let u;
  try { u = new URL(raw); } catch { throw new HttpError(400, "Bad url."); }
  if (!allowed(u)) throw new HttpError(403, "Only Magic Hour video URLs are allowed.");
  const up = await fetch(u);
  if (!up.ok) throw new HttpError(502, `Could not fetch video (${up.status}).`);
  return new Response(up.body, {
    headers: {
      "content-type": up.headers.get("content-type") || "video/mp4",
      "cache-control": "no-store",
    },
  });
});
