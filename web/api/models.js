// GET  ->  the video models the site can use, with list prices, lengths and end-frame support.
// The Model Arena page reads this so the page and the server never disagree.
import { route } from "./_mh.js";
import { MODELS } from "./_models.js";

export default route({
  GET: async (req, res) => {
    res.setHeader("cache-control", "public, max-age=3600");
    return { models: MODELS };
  },
});
