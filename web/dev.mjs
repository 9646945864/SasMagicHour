// Local dev server: serves index.html and runs the /api functions like Vercel does.
//   node dev.mjs              -> real Magic Hour API (uses the key you paste in the page)
//   MH_MOCK=1 node dev.mjs    -> fake Magic Hour backend, no key or credits needed
import http from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";

const PORT = Number(process.env.PORT || 3000);
const MOCK = !!process.env.MH_MOCK;
if (MOCK) process.env.MH_BASE = `http://localhost:${PORT}/mock`;

const SECURITY_HEADERS = JSON.parse(await readFile(new URL("./vercel.json", import.meta.url), "utf8")).headers[0].headers;
const routes = {};
for (const name of ["upload", "create", "status", "video", "suggest", "voices"]) {
  routes[`/api/${name}`] = await import(`./api/${name}.js`);
}

// ---- mock Magic Hour (only with MH_MOCK=1). Needs ffmpeg (set FFMPEG=path if it isn't on PATH).
const mockPolls = new Map();
let mockUploads = 0;
const FFMPEG = process.env.FFMPEG || "ffmpeg";
const TMP = (await import("node:os")).tmpdir();
const mockFiles = {};
function mockFile(name, args) {
  if (mockFiles[name]) return mockFiles[name];
  const out = `${TMP}/photo_to_ads_${name}`;
  if (!existsSync(out)) execFileSync(FFMPEG, ["-v", "error", "-y", ...args, out]);
  return (mockFiles[name] = out);
}
const getMockClip = () => mockFile("clip.mp4", ["-f", "lavfi", "-i", "testsrc2=size=480x854:rate=30:duration=5", "-pix_fmt", "yuv420p"]);
// fake "talking presenter": moving test pattern plus a tone, so the audio path can be tested
const getMockTalk = () => mockFile("talk.mp4", ["-f", "lavfi", "-i", "testsrc=size=480x854:rate=30:duration=4",
  "-f", "lavfi", "-i", "sine=frequency=440:duration=4", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"]);
const getMockVoice = () => mockFile("voice2s.mp3", ["-f", "lavfi", "-i", "sine=frequency=600:duration=2"]);   // one short spoken line
const getMockMusic = () => mockFile("music.mp3", ["-f", "lavfi", "-i", "sine=frequency=220:duration=20"]);
const getMockImg = () => mockFile("presenter.jpg", ["-f", "lavfi", "-i", "color=c=0x3355aa:size=576x1024", "-frames:v", "1"]);
async function mock(req, res, url) {
  const send = (o, s = 200) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
  if (url.pathname === "/mock/v1/files/upload-urls")
  {
    const f = "photo" + (++mockUploads) + ".jpg";   // unique per upload, so tests can tell photos apart
    return send({ items: [{ upload_url: `http://localhost:${PORT}/mock/put/${f}`, expires_at: "", file_path: "api-assets/mock/" + f }] });
  }
  if (url.pathname.startsWith("/mock/put/")) { req.resume(); return req.on("end", () => send({})); }
  const newId = (p) => p + Math.random().toString(36).slice(2, 10);
  if (url.pathname === "/mock/v1/image-to-video") return send({ id: newId("mock"), credits_charged: 120 });
  if (url.pathname === "/mock/v1/ai-ugc-ad") return send({ id: newId("mockugc"), credits_charged: 300 });
  if (url.pathname === "/mock/v1/ai-image-editor") return send({ id: newId("mockimg"), credits_charged: 50 });
  if (url.pathname === "/mock/v1/ai-voice-generator") return send({ id: newId("mockvoice"), credits_charged: 10 });
  if (url.pathname === "/mock/v1/ai-music-generator") return send({ id: newId("mockmusic"), credits_charged: 20 });
  if (url.pathname === "/mock/v1/voices")
    return send({ voices: [
      { id: "cv-0001", name: "Ashley", preview_url: `http://localhost:${PORT}/mock/voice.mp3` },
      { id: "cv-0002", name: "Marcus", preview_url: `http://localhost:${PORT}/mock/voice.mp3` },
      { id: "Morgan Freeman", name: "Morgan Freeman", preview_url: null },   // must be filtered out
    ], next_cursor: null });
  if (/^\/mock\/v1\/(video|image|audio)-projects\//.test(url.pathname)) {
    const id = url.pathname.split("/").pop(), n = (mockPolls.get(id) || 0) + 1;
    mockPolls.set(id, n);
    const pick = (img, ugc, voice, music, other) => id.startsWith("mockimg") ? img : id.startsWith("mockugc") ? ugc
      : id.startsWith("mockvoice") ? voice : id.startsWith("mockmusic") ? music : other;
    const file = pick("presenter.jpg", "talk.mp4", "voice.mp3", "music.mp3", "clip.mp4");
    const credits = pick(50, 300, 10, 20, 120);
    const pollsNeeded = pick(2, 6, 2, 3, 2);   // the talking presenter is the slow one, like the real API
    return send(n < pollsNeeded ? { id, status: "rendering", credits_charged: credits, downloads: [] }
      : { id, status: "complete", credits_charged: credits, downloads: [{ url: `http://localhost:${PORT}/mock/${file}` }] });
  }
  const files = { "/mock/clip.mp4": [getMockClip, "video/mp4"], "/mock/talk.mp4": [getMockTalk, "video/mp4"],
    "/mock/presenter.jpg": [getMockImg, "image/jpeg"], "/mock/voice.mp3": [getMockVoice, "audio/mpeg"],
    "/mock/music.mp3": [getMockMusic, "audio/mpeg"] };
  if (files[url.pathname]) {
    const [get, type] = files[url.pathname];
    res.writeHead(200, { "content-type": type });
    return res.end(await readFile(get()));
  }
  send({ message: "not found" }, 404);
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  for (const h of SECURITY_HEADERS) res.setHeader(h.key, h.value);   // same protections as on Vercel, so problems show up here first
  try {
    if (MOCK && url.pathname.startsWith("/mock/")) return mock(req, res, url);
    const mod = routes[url.pathname];
    if (mod) return mod.default(req, res);   // same classic (req, res) handler Vercel runs
    if (url.pathname === "/" || url.pathname === "/index.html") {
      res.writeHead(200, { "content-type": "text/html" });
      return res.end(await readFile(new URL("./index.html", import.meta.url)));
    }
    res.writeHead(404); res.end("Not found");
  } catch (e) {
    console.error(e); res.writeHead(500); res.end(String(e));
  }
}).listen(PORT, () => console.log(`photo-to-ads on http://localhost:${PORT}${MOCK ? "  (MOCK Magic Hour)" : ""}`));
