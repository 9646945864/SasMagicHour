// Shared helpers for talking to the Magic Hour API.
// The visitor's API key arrives in the `x-magic-hour-key` header, is used for this one
// request only, and is never stored or logged.

export const MH_BASE = process.env.MH_BASE || "https://api.magichour.ai";

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

export function getKey(request) {
  const key = (request.headers.get("x-magic-hour-key") || "").trim();
  if (!key || key.length < 10 || key.length > 300) {
    throw new HttpError(401, "Missing or invalid Magic Hour API key.");
  }
  return key;
}

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function mh(key, path, { method = "GET", body } = {}) {
  const res = await fetch(MH_BASE + path, {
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
  try { data = text ? JSON.parse(text) : {}; } catch { data = { message: text }; }
  if (!res.ok) {
    const msg = data.message || data.error?.message || data.code || `Magic Hour error ${res.status}`;
    const hint = res.status === 401 ? " Check that your API key is correct."
      : res.status === 402 ? " Your Magic Hour account doesn't have enough credits (or needs a paid plan)."
      : "";
    throw new HttpError(res.status, msg + hint);
  }
  return data;
}

export function handle(fn) {
  return async (request) => {
    try {
      return await fn(request);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      return json({ error: e.message || "Something went wrong." }, status);
    }
  };
}
