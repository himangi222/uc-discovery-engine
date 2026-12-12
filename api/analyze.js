// Vercel serverless function: POST /api/analyze  { "text": "..." }
const { callGemini, CODEBOOK } = require("./_engine");

const hits = new Map(); // best-effort rate limit (resets when the function restarts)
function limited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 3600e3);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > 80;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST" });
  const ip = String(req.headers["x-forwarded-for"] || "x").split(",")[0];
  if (limited(ip)) return res.status(429).json({ error: "Too many tries this hour. Please wait." });

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (e) { body = {}; }
  }
  const text = String((body && body.text) || "").trim();
  if (text.length < 15) return res.status(400).json({ error: "Please paste a longer post (at least 15 characters)." });
  if (text.length > 1500) return res.status(400).json({ error: "Please keep it under 1500 characters." });

  try {
    const out = await callGemini(text);
    const labels = Object.fromEntries(CODEBOOK.map((c) => [c.code, c.label]));
    out.result.codes = out.result.codes.map((c) => ({ ...c, label: labels[c.code] }));
    return res.status(200).json(out);
  } catch (e) {
    if (e.code === "NO_KEY")
      return res.status(503).json({ error: "The AI key is not set on the server yet.", setup: true });
    return res.status(502).json({ error: "The AI call failed. Try again in a minute.", detail: String(e.message).slice(0, 200) });
  }
};
