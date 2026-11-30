// GET  ->  { voices: [{ id, name, preview_url }] }
// Magic Hour's text-to-speech voices for the voiceover picker. Only the regular "cv-" voices are
// returned: the API also offers celebrity voices, which would be impersonation in an ad.
import { route, getKey, mh } from "./_mh.js";

export default route({
  GET: async (req) => {
    const key = getKey(req);
    const voices = [];
    let cursor = null;
    for (let page = 0; page < 5; page++) {
      const q = "?limit=100" + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "");
      const r = await mh(key, "/v1/voices" + q);
      for (const v of r.voices || []) {
        if (/^cv-\d+$/.test(v.id)) voices.push({ id: v.id, name: v.name, preview_url: v.preview_url || null });
      }
      cursor = r.next_cursor;
      if (!cursor) break;
    }
    return { voices };
  },
});
