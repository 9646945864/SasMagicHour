// POST { image: <base64 jpeg>, product?, feature?, audience? }  ->  ad copy suggestions
// Looks at the product photo with Gemini and drafts the form: name, category, hooks,
// benefits, button and scenes. Never writes proof lines or offers (those must be true).
//
// Uses the SITE OWNER's key from the GEMINI_API_KEY environment variable, so visitors
// don't need one. Each visitor gets SUGGEST_LIMIT suggestions per day (default 5).
import { route, readJson, HttpError } from "./_mh.js";

const MODEL = () => process.env.GEMINI_MODEL || "gemini-3.8-flash";
const LIMIT = () => Number(process.env.SUGGEST_LIMIT || 5);
const DAY = 24 * 60 * 60 * 1000;

const CATEGORIES = ["gaming", "beauty", "food", "fitness", "fashion", "home", "tech", "pets", "kids", "other"];
// camera moves the page offers for each kind of ad (keys must match MOTIONS in index.html)
const KINDS = {
  product: {
    what: "a physical product. The photo shows the product",
    scenes: { spin: "gentle small turn, front stays visible", orbit: "small camera arc around the front", reveal: "light drops, then a beam reveals it", lifestyle: "the photo's own setting comes to life",
      closeup: "macro details", float: "floats with sparkles (not for open drinks or heavy items)", drop: "hops up and lands with a bounce (not for open drinks, fragile or heavy items)", pushin: "slow push-in (safest for large items)" },
  },
  service: {
    what: "a service business (e.g. cleaning, salon, repairs, coaching). The photo shows their work, team or a result",
    scenes: { svc_life: "people and scene move naturally", svc_reveal: "light sweep", svc_orbit: "camera arc around the scene",
      svc_pushin: "slow push-in (safest)" },
  },
  website: {
    what: "a website or app. The image is a screenshot of it",
    scenes: { web_pushin: "slow push-in (safest, best for text-heavy screens)", web_scroll: "gentle downward scroll",
      web_glow: "light sweep and particles", web_tilt: "screen tilts in 3D" },
  },
};
const SCENES = Object.values(KINDS).flatMap((k) => Object.keys(k.scenes));

// ---- per-visitor cap
// Kept in memory, so it's per server instance and resets when Vercel recycles the
// function. Good enough to stop casual overuse; set a spend cap in Google AI Studio too.
const hits = new Map();   // ip -> { n, reset }
const TOTAL = () => Number(process.env.SUGGEST_TOTAL || 200);   // everyone together, per server instance per day
const all = { n: 0, reset: 0 };
function checkLimit(req) {
  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "?").split(",")[0].trim();
  const now = Date.now();
  if (now > all.reset) { all.n = 0; all.reset = now + DAY; }
  if (all.n >= TOTAL()) throw new HttpError(429, "The AI helper has reached today's limit. Pick from the ideas below instead.");
  let h = hits.get(ip);
  if (!h || now > h.reset) h = { n: 0, reset: now + DAY };
  if (h.n >= LIMIT()) {
    throw new HttpError(429, "You've used today's free AI suggestions. Pick from the ideas below instead.");
  }
  h.n++; all.n++;   // the total is never refunded: failed tries still reach Google
  hits.set(ip, h);
  if (hits.size > 5000) for (const [k, v] of hits) if (now > v.reset) hits.delete(k);
  return { left: LIMIT() - h.n, refund: () => { h.n = Math.max(0, h.n - 1); } };
}

// Only answer requests coming from this site's own page. Browsers always send Origin on a POST, so a request
// without it is a script. A script can fake the header, so this stops casual abuse only: the limits above and
// the spending limit on the Google key are what cap the cost.
function checkOrigin(req) {
  let host = "";
  try { host = new URL(req.headers.origin || "").host; } catch {}
  if (!host || host !== req.headers.host) throw new HttpError(403, "Not allowed.");
}

const clip = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);

const SCHEMA = {
  type: "object",
  properties: {
    product:  { type: "string", description: "Short product name, max 40 chars. Use the brand/name visible on the product if there is one." },
    category: { type: "string", enum: CATEGORIES },
    feature:  { type: "string", description: "What makes it special, max 50 chars, lowercase start, no claims you can't see." },
    audience: { type: "string", description: "Who it's for, max 30 chars, e.g. 'pc gamers'." },
    hooks:    { type: "array", items: { type: "string" }, description: "3 different scroll-stopping opening lines, max 60 chars each." },
    benefits: { type: "array", items: { type: "string" }, description: "3 different benefit lines, max 50 chars each." },
    cta:      { type: "string", description: "Button text, max 18 chars." },
    script:   { type: "string", description: "What an on-camera presenter says to open the ad: 1-2 short spoken sentences, max 22 words, no *stars*." },
    scenes:   { type: "array", items: { type: "string", enum: SCENES }, description: "The 3 camera moves that would show this product best." },
  },
  required: ["product", "category", "feature", "audience", "hooks", "benefits", "cta", "scenes", "script"],
};

function schemaFor(kind) {
  const s = structuredClone(SCHEMA);
  s.properties.scenes.items.enum = Object.keys(KINDS[kind].scenes);
  if (kind !== "product") {
    s.properties.product.description = "Short business, service, website or app name, max 40 chars. Use the name visible in the image if there is one.";
    s.properties.cta.description = kind === "website" ? "Button text like 'Try it free' or 'Sign up', max 18 chars." : "Button text like 'Book now', max 18 chars.";
  }
  return s;
}

function prompt({ kind, product, feature, audience }) {
  const K = KINDS[kind];
  return [
    "You write short captions for vertical (TikTok/Reels) video ads for small businesses.",
    `This ad is for ${K.what}. Look at the image and fill in the ad form.`,
    kind !== "product" && `Set category to "other".`,
    product && `The seller says the name is: "${product}". Keep that name.`,
    feature && `The seller says what makes it special: "${feature}".`,
    audience && `The seller says it's for: "${audience}".`,
    "Rules:",
    "- Put *stars* around the 1-2 most important words in each hook and benefit, e.g. 'Back *sore* after gaming?'.",
    "- Hooks: one problem question, one 'POV:'/curiosity line, one direct line. Punchy, no hashtags, no emoji.",
    "- Script: casual and natural, like a creator talking to camera: open with the first hook's idea, then the main benefit.",
    "  The presenter is AI-generated, so they must NOT claim personal experience ('I've used this for months', 'my back stopped hurting').",
    "- NEVER invent facts: no ratings, review counts, prices, discounts, awards, durations or specs you can't see in the photo or weren't told.",
    "- Plain everyday words. Respect the character limits.",
    "- Scenes, pick the 3 that suit this image best: " + Object.entries(K.scenes).map(([k, d]) => `${k}=${d}`).join(", ") + ".",
  ].filter(Boolean).join("\n");
}

// Try the configured model with a strict JSON schema first. If that fails in a way another
// try can fix (400/404: unknown model or unsupported setting; 500/503: Google overloaded),
// retry with simpler settings, then a lighter model, then the "latest Flash" alias.
// Note: Gemini 3+ models reject `temperature`, so it is deliberately not sent.
const RETRYABLE = new Set([400, 404, 500, 502, 503, 504]);
async function askGemini(key, image, info) {
  const attempts = [
    { model: MODEL(), schema: true },
    { model: MODEL(), schema: false },
    { model: "gemini-3.5-flash-lite", schema: true },   // lighter, usually free when Flash is busy
    { model: "gemini-flash-latest", schema: false },
  ].filter((a, i, all) => all.findIndex((b) => b.model === a.model && b.schema === a.schema) === i);

  const deadline = Date.now() + 50_000;   // stay under Vercel's 60 s function limit
  let last = null;
  for (const a of attempts) {
    const left = deadline - Date.now();
    if (left < 8_000) break;
    if (last && last.status >= 500) await new Promise((r) => setTimeout(r, 1200));   // give Google a moment
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(a.model)}:generateContent`;
    const generationConfig = { responseMimeType: "application/json" };
    if (a.schema) generationConfig.responseSchema = schemaFor(info.kind);
    let res, data;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "x-goog-api-key": key, "content-type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [
            { inline_data: { mime_type: "image/jpeg", data: image } },
            { text: prompt(info) + (a.schema ? "" : "\nReply with only a JSON object with keys: product, category, feature, audience, hooks (array of 3), benefits (array of 3), cta, scenes (array of 3), script.") },
          ] }],
          generationConfig,
        }),
        signal: AbortSignal.timeout(Math.min(20_000, left - 2_000)),
      });
      data = await res.json().catch(() => ({}));
    } catch (e) {
      // timeout or network blip: count it like an overloaded server and try the next option
      console.error(`[photo-to-ads] gemini ${a.model}: ${e?.name === "TimeoutError" ? "timed out" : e?.message}`);
      last = { status: 504, msg: "timed out" };
      continue;
    }

    if (res.ok) {
      const text = (data.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("")
        .replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "");
      try { return JSON.parse(text); }
      catch {
        console.error(`[photo-to-ads] gemini ${a.model}: unreadable answer: ${text.slice(0, 200)}`);
        last = { status: 200, msg: "unreadable answer" };
        continue;
      }
    }

    // log Google's exact reason for the site owner (Vercel → Logs)
    const msg = data.error?.message || "";
    console.error(`[photo-to-ads] gemini ${a.model} (schema ${a.schema ? "on" : "off"}) -> ${res.status}: ${msg}`.slice(0, 500));
    last = { status: res.status, msg };
    if (!RETRYABLE.has(res.status)) break;                       // key or quota problem: retrying won't help
    if (/api key/i.test(msg)) break;                              // invalid key comes back as a 400
  }

  // a message the visitor can act on, plus the code so the site owner can find it in the logs
  const s = last?.status, m = last?.msg || "";
  const why = /api key/i.test(m) || s === 401 || s === 403
    ? "This site's Gemini API key isn't working. (Site owner: check GEMINI_API_KEY in Vercel.)"
    : s === 429 ? "The AI helper is out of quota right now. Try again later."
    : s >= 500 ? "Google's AI is overloaded right now. Try again in a minute."
    : "The AI helper couldn't read this photo.";
  throw new HttpError(502, `${why} Pick from the ideas below instead. (Gemini error ${s ?? "?"})`);
}

// fake answers for local testing (MH_MOCK=1, no Gemini key)
function mockAnswer(info) {
  const base = {
    product: { product: "Eureka Gaming Chair", category: "gaming", feature: "ergonomic racing-style seat", audience: "pc gamers",
      hooks: ["Back *sore* after gaming?", "POV: your setup finally looks *pro*.", "Your chair is holding you *back*."],
      benefits: ["Comfort for *long* sessions", "Built for *serious* gamers", "Level up your *whole* setup"],
      cta: "Shop now", scenes: ["spin", "lifestyle", "reveal"], script: "Back sore after gaming? This chair is built for long sessions." },
    service: { product: "Sparkle Home Cleaning", category: "other", feature: "same-day deep cleaning", audience: "busy families",
      hooks: ["No time to *clean* this weekend?", "POV: you come home to a *spotless* house.", "Let the *pros* handle it."],
      benefits: ["Your weekends, *back*", "A *spotless* home, zero effort", "Friendly, *careful* cleaners"],
      cta: "Book now", scenes: ["svc_life", "svc_reveal", "svc_pushin"], script: "No time to clean this weekend? Let the pros make your home spotless." },
    website: { product: "PlanIt Budget App", category: "other", feature: "tracks every expense automatically", audience: "young adults",
      hooks: ["Where does your money *go*?", "POV: you finally *stick* to a budget.", "Budgeting, but *actually* easy."],
      benefits: ["Every expense in *one* place", "See your money at a *glance*", "Set up in *minutes*"],
      cta: "Try it free", scenes: ["web_pushin", "web_scroll", "web_glow"], script: "Ever wonder where your money goes? This app puts every expense in one place." },
  }[info.kind];
  return { ...base, product: info.product || base.product };
}

export default route({
  POST: async (req) => {
    checkOrigin(req);
    const body = await readJson(req);
    const image = typeof body.image === "string" ? body.image : "";
    if (!image) throw new HttpError(400, "Add a product photo first.");
    if (image.length > 5_500_000) throw new HttpError(413, "Photo is too large.");
    if (!image.startsWith("/9j/")) throw new HttpError(400, "That isn't a JPEG photo.");   // the page always sends JPEG
    const info = { kind: Object.hasOwn(KINDS, String(body.kind)) ? body.kind : "product",
      product: clip(body.product, 40), feature: clip(body.feature, 50), audience: clip(body.audience, 30) };

    const key = process.env.GEMINI_API_KEY;
    if (!key && !process.env.MH_MOCK) throw new HttpError(503, "AI suggestions aren't set up on this site yet.");
    const { left, refund } = checkLimit(req);
    let raw;
    try { raw = key ? await askGemini(key, image, info) : mockAnswer(info); }
    catch (e) { refund(); throw e; }   // failed tries don't count against the visitor

    // clean up whatever came back so the page can trust it
    const list = (a, n) => (Array.isArray(a) ? a : []).map((s) => clip(s, n)).filter(Boolean).slice(0, 3);
    return {
      product: info.product || clip(raw.product, 40),
      category: CATEGORIES.includes(raw.category) ? raw.category : "other",
      feature: info.feature || clip(raw.feature, 50),
      audience: info.audience || clip(raw.audience, 30),
      hooks: list(raw.hooks, 70),
      benefits: list(raw.benefits, 70),
      cta: clip(raw.cta, 24) || "Shop now",
      script: clip(String(raw.script || "").replace(/\*/g, ""), 300),
      scenes: [...new Set((Array.isArray(raw.scenes) ? raw.scenes : []).filter((s) => Object.hasOwn(KINDS[info.kind].scenes, String(s))))].slice(0, 4),
      left,
    };
  },
});
