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

const routes = {};
for (const name of ["upload", "create", "status", "video"]) {
  routes[`/api/${name}`] = await import(`./api/${name}.js`);
}

// ---- mock Magic Hour (only with MH_MOCK=1)
const mockPolls = new Map();
let mockClip = null;
function getMockClip() {
  if (mockClip) return mockClip;
  const out = "/tmp/mock_clip.mp4";
  if (!existsSync(out)) {
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i",
      "testsrc2=size=480x854:rate=30:duration=5", "-pix_fmt", "yuv420p", out]);
  }
  return (mockClip = out);
}
async function mock(req, res, url) {
  const send = (o, s = 200) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
  if (url.pathname === "/mock/v1/files/upload-urls")
    return send({ items: [{ upload_url: `http://localhost:${PORT}/mock/put/x.jpg`, expires_at: "", file_path: "api-assets/mock/x.jpg" }] });
  if (url.pathname.startsWith("/mock/put/")) { req.resume(); return req.on("end", () => send({})); }
  if (url.pathname === "/mock/v1/image-to-video")
    return send({ id: "mock" + Math.random().toString(36).slice(2, 10), credits_charged: 120 });
  if (url.pathname.startsWith("/mock/v1/video-projects/")) {
    const id = url.pathname.split("/").pop(), n = (mockPolls.get(id) || 0) + 1;
    mockPolls.set(id, n);
    return send(n < 2 ? { id, status: "rendering", credits_charged: 120, downloads: [] }
      : { id, status: "complete", credits_charged: 120, downloads: [{ url: `http://localhost:${PORT}/mock/clip.mp4` }] });
  }
  if (url.pathname === "/mock/clip.mp4") {
    res.writeHead(200, { "content-type": "video/mp4" });
    return res.end(await readFile(getMockClip()));
  }
  send({ message: "not found" }, 404);
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (MOCK && url.pathname.startsWith("/mock/")) return mock(req, res, url);
    const mod = routes[url.pathname];
    if (mod) {
      const handler = mod[req.method];
      if (!handler) { res.writeHead(405); return res.end(); }
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const request = new Request(url, {
        method: req.method, headers: req.headers,
        body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks),
      });
      const r = await handler(request);
      res.writeHead(r.status, Object.fromEntries(r.headers));
      return res.end(Buffer.from(await r.arrayBuffer()));
    }
    if (url.pathname === "/" || url.pathname === "/index.html") {
      res.writeHead(200, { "content-type": "text/html" });
      return res.end(await readFile(new URL("./index.html", import.meta.url)));
    }
    res.writeHead(404); res.end("Not found");
  } catch (e) {
    console.error(e); res.writeHead(500); res.end(String(e));
  }
}).listen(PORT, () => console.log(`photo-to-ads on http://localhost:${PORT}${MOCK ? "  (MOCK Magic Hour)" : ""}`));
