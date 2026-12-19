// Magic Hour image-to-video models: credits per second at each resolution, the clip lengths each accepts,
// and where an end frame works. From docs.magichour.ai/api-reference/models and the image-to-video
// reference (checked December 2026). Rates are list prices before audio; the real charge is read from
// each finished job. `free`: usable on Magic Hour's free plan (at 480p).
// `loops`: still moves when the first and last frame are the same photo. MiniMax H3, Kling 3.0 and Veo 3.1 Lite
// came back nearly frozen that way (tested December 2026), so Photo to Ads only does it for models marked here.
export const MODELS = {
  "ltx-2.5":           { name: "LTX 2.5",           free: true,  loops: true, rate: { "480p": 24, "720p": 48, "1080p": 72 },   dur: { min: 1, max: 60 },  end: ["480p", "720p", "1080p"], note: "fastest, cheap" },
  "minimax-h3":        { name: "MiniMax H3",        free: true,  rate: { "480p": 24, "720p": 48, "1080p": 72 },   dur: { min: 1, max: 30 },  end: ["480p", "720p", "1080p"], note: "high-quality alternative" },
  "wan-2.2":           { name: "Wan 2.2",           free: true,  rate: { "480p": 24, "720p": 48, "1080p": 72 },   dur: [3, 4, 5, 6, 7, 8, 9, 10, 15], end: [], note: "action and camera movement" },
  "kling-2.6":         { name: "Kling 2.6",         rate: { "720p": 36, "1080p": 48 },                            dur: [5, 10],  end: ["1080p"], note: "motion-heavy, low cost" },
  "kling-3.0":         { name: "Kling 3.0",         rate: { "720p": 60, "1080p": 72 },                            dur: { min: 3, max: 15 },  end: ["720p", "1080p"], note: "strong quality and value" },
  "kling-4.0":         { name: "Kling 4.0",         rate: { "720p": 80, "1080p": 120 },                           dur: { min: 3, max: 30 },  end: ["720p", "1080p"], note: "cinematic" },
  "veo3.1-lite":       { name: "Veo 3.1 Lite",      rate: { "720p": 48, "1080p": 72 },                            dur: [4, 6, 8], end: ["720p", "1080p"], endMax: 8, note: "realism at lower cost" },
  "veo3.1":            { name: "Veo 3.1",           rate: { "720p": 96, "1080p": 120 },                           dur: [4, 6, 8], end: ["720p", "1080p"], endMax: 8, note: "realistic detail" },
  "gemini-omni-1.2":   { name: "Gemini Omni 1.2",   rate: { "720p": 72, "1080p": 102 },                           dur: { min: 3, max: 15 },  end: ["720p", "1080p"], endMax: 10, note: "precise clips" },
  "wan-3.0":           { name: "Wan 3.0",           rate: { "480p": 48, "720p": 96, "1080p": 180 },               dur: { min: 2, max: 30 },  end: ["480p", "720p", "1080p"], note: "long clips, end-frame control" },
  "seedance-1.5":      { name: "Seedance 1.5",      rate: { "480p": 30, "720p": 60, "1080p": 90 },                dur: { min: 4, max: 12 },  end: ["480p", "720p", "1080p"], note: "smooth, consistent motion" },
  "seedance-2.0-mini": { name: "Seedance 2.0 Mini", rate: { "480p": 48, "720p": 120 },                            dur: { min: 4, max: 15 },  end: [], note: "faster reference-led clips" },
  "seedance-2.0-fast": { name: "Seedance 2.0 Fast", rate: { "480p": 84, "720p": 180 },                            dur: { min: 4, max: 15 },  end: ["480p", "720p"], note: "fast, consistent motion" },
  "seedance-2.0":      { name: "Seedance 2.0",      rate: { "480p": 96, "720p": 216, "1080p": 528 },              dur: { min: 4, max: 15 },  end: ["480p", "720p", "1080p"], note: "precise subject control" },
  "seedance-2.5":      { name: "Seedance 2.5",      rate: { "480p": 144, "720p": 288, "1080p": 720 },             dur: { min: 4, max: 30 },  end: ["480p", "720p", "1080p"], note: "premium realism and detail" },
};

// The length closest to `want` that the model accepts. `dur` is { min, max } (any whole second between)
// or a list of the only lengths allowed (Veo: 4/6/8, Kling 2.6: 5/10).
export function fitSeconds(model, want) {
  const d = MODELS[model]?.dur;
  const w = Math.round(Number(want) || 5);
  if (!d) return w;
  if (!Array.isArray(d)) return Math.min(Math.max(w, d.min), d.max);
  return d.reduce((best, v) => (Math.abs(v - w) < Math.abs(best - w) ? v : best), d[0]);
}

export const endFrameOk = (model, resolution, seconds) => {
  const m = MODELS[model];
  return !!m && m.end.includes(resolution) && (!m.endMax || seconds <= m.endMax);
};
