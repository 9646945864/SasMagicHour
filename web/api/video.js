// GET ?url=<magic hour download url>  ->  the file's bytes, served from this site.
// Lets the browser edit the clip on a <canvas> even if Magic Hour's CDN doesn't send CORS
// headers. Only media files from Magic Hour are passed on (see fetchMedia), never web pages.
import { route, query, fetchMedia } from "./_mh.js";

export default route({
  GET: async (req, res) => {
    const { type, bytes } = await fetchMedia(query(req).get("url") || "");
    res.statusCode = 200;
    res.setHeader("content-type", type);
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("content-disposition", "attachment");   // a pasted link downloads the file instead of opening it here
    res.setHeader("cache-control", "no-store");
    res.end(bytes);
  },
});
