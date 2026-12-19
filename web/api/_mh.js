// Shared helpers for talking to the Magic Hour API.
// The visitor's API key arrives in the `x-magic-hour-key` header, is used for this one
// request only, and is never stored or logged.

export const MH_BASE = () => process.env.MH_BASE || "https://api.magichour.ai";

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function getKey(req) {
  const key = String(req.headers["x-magic-hour-key"] || "").trim();
  if (!key || key.length < 10 || key.length > 300) {
    throw new HttpError(401, "Missing or invalid Magic Hour API key.");
  }
  return key;
}

export async function mh(key, path, { method = "GET", body } = {}) {
  const res = await fetch(MH_BASE() + path, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { message: text.slice(0, 300) }; }
  if (!res.ok) {
    const msg = data.message || data.error?.message || data.code || `Magic Hour error ${res.status}`;
    const hint = /plan_upgrade_required|subscription_required/.test(data.code || "") ? " This model needs a paid Magic Hour plan."
      : res.status === 401 ? " Check that your API key is correct."
      : data.code === "insufficient_credits" && data.credits_required != null ? ` It needs ${data.credits_required} credits and you have ${data.credits_available ?? 0}.`
      : res.status === 402 ? " Your Magic Hour account doesn't have enough credits (or needs a paid plan)."
      : "";
    throw new HttpError(res.status, (hint ? msg.replace(/[.\s]*$/, ".") : msg) + hint);
  }
  return data;
}

// Only Magic Hour's own hosts (and localhost in mock mode), so routes can't become open proxies.
export function allowedMediaUrl(u) {
  if (process.env.MH_MOCK && (u.hostname === "localhost" || u.hostname === "127.0.0.1")) return true;
  return u.protocol === "https:" &&
    (u.hostname === "magichour.ai" || u.hostname.endsWith(".magichour.ai"));
}

// Fetch a picture, video or sound from Magic Hour. Every redirect is checked too, and anything that isn't
// media (a web page, a script, an SVG) is refused, so this site can't be used to show someone else's page.
const MEDIA = /^(video\/[\w.+-]+|audio\/[\w.+-]+|image\/(jpeg|png|webp))$/;
const BY_EXT = { mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
export async function fetchMedia(url) {
  let u;
  try { u = new URL(url); } catch { throw new HttpError(400, "Bad url."); }
  for (let hop = 0; hop < 4; hop++) {
    if (!allowedMediaUrl(u)) throw new HttpError(403, "Only Magic Hour files are allowed.");
    const r = await fetch(u, { redirect: "manual" });
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) { u = new URL(r.headers.get("location"), u); continue; }
    if (!r.ok) throw new HttpError(502, `Couldn't fetch the file (${r.status}).`);
    let type = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!type || /octet-stream$/.test(type)) type = BY_EXT[u.pathname.split(".").pop().toLowerCase()] || "";   // storage often sends no real type
    if (!MEDIA.test(type)) throw new HttpError(415, "That isn't a video, sound or picture.");
    return { type, bytes: Buffer.from(await r.arrayBuffer()) };
  }
  throw new HttpError(502, "Too many redirects.");
}

// Upload bytes to Magic Hour storage and return the file_path that other endpoints accept.
export async function uploadBytes(key, bytes, ext) {
  const { items } = await mh(key, "/v1/files/upload-urls", {
    method: "POST",
    body: { items: [{ type: "image", extension: ext }] },
  });
  if (!items?.[0]?.upload_url) throw new HttpError(502, "Magic Hour didn't return an upload URL.");
  const put = await fetch(items[0].upload_url, { method: "PUT", body: bytes });
  if (!put.ok) throw new HttpError(502, `Upload to Magic Hour failed (${put.status}).`);
  return items[0].file_path;
}

// Read the JSON body whether or not the platform already parsed it.
export async function readJson(req) {
  if (req.body !== undefined && req.body !== null && req.body !== "") {
    if (typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
    return JSON.parse(Buffer.isBuffer(req.body) ? req.body.toString("utf8") : req.body);
  }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw new HttpError(400, "Request body wasn't valid JSON."); }
}

export function query(req) {
  return new URL(req.url, "http://localhost").searchParams;
}

export function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(data));
}

// Classic Node handler (works on every Vercel project and in dev.mjs).
// `handlers` = { GET: async (req, res) => data, POST: ... }; returned data is sent as JSON.
export function route(handlers) {
  return async function handler(req, res) {
    try {
      const fn = handlers[req.method];
      if (!fn) return sendJson(res, 405, { error: `Use ${Object.keys(handlers).join(" or ")}.` });
      const data = await fn(req, res);
      if (data !== undefined && !res.writableEnded) sendJson(res, 200, data);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      // log the message only, never headers (they contain the visitor's key)
      console.error(`[photo-to-ads] ${req.method} ${req.url?.split("?")[0]} -> ${status}: ${e?.message}`);
      if (!res.headersSent) sendJson(res, status, { error: e?.message || "Something went wrong." });
      else res.end();
    }
  };
}
