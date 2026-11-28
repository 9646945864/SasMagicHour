// POST { image: <base64 jpeg>, ext: "jpg" }  ->  { file_path }
// Gets a signed upload URL from Magic Hour and uploads the photo to it.
import { handle, getKey, mh, json, HttpError } from "./_mh.js";

export const POST = handle(async (request) => {
  const key = getKey(request);
  const { image, ext = "jpg" } = await request.json();
  if (!image || typeof image !== "string") throw new HttpError(400, "No image received.");
  if (!/^(jpg|jpeg|png|webp)$/.test(ext)) throw new HttpError(400, "Use a JPG, PNG, or WEBP photo.");

  const bytes = Buffer.from(image, "base64");
  if (bytes.length > 4_000_000) throw new HttpError(413, "Photo is too large after compression.");

  const { items } = await mh(key, "/v1/files/upload-urls", {
    method: "POST",
    body: { items: [{ type: "image", extension: ext }] },
  });
  const { upload_url, file_path } = items[0];

  const put = await fetch(upload_url, { method: "PUT", body: bytes });
  if (!put.ok) throw new HttpError(502, `Upload to Magic Hour failed (${put.status}).`);

  return json({ file_path });
});
