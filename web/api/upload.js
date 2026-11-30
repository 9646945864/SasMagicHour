// POST { image: <base64 jpeg>, ext: "jpg" }  ->  { file_path }
// Gets a signed upload URL from Magic Hour and uploads the photo to it.
import { route, getKey, readJson, uploadBytes, HttpError } from "./_mh.js";

export default route({
  POST: async (req) => {
    const key = getKey(req);
    const { image, ext = "jpg" } = await readJson(req);
    if (!image || typeof image !== "string") throw new HttpError(400, "No image received.");
    if (!/^(jpg|jpeg|png|webp)$/.test(ext)) throw new HttpError(400, "Use a JPG, PNG, or WEBP photo.");

    const bytes = Buffer.from(image, "base64");
    if (bytes.length > 4_000_000) throw new HttpError(413, "Photo is too large after compression.");

    return { file_path: await uploadBytes(key, bytes, ext) };
  },
});
