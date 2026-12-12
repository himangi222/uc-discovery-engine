// POST /api/ai  { prompt }  ->  { json, model, removed }
// Used by the UC Home Hub (Ask UC). Customer-side only: it never books, messages or acts on any account.
const BAD = /(₹|\brs\.?\s?\d|\binr\b|discount|coupon|\boffer|membership|% ?off|cashback|save money|limited time|hurry|before it'?s too late|छूट|डिस्काउंट|कूपन|ऑफ़र|ऑफर|मुफ़्त|मुफ्त|कैशबैक)/i;
const OFFPLAN = /(local (provider|technician|electrician|plumber|mechanic|shop)|neighbou?rs?\b|do it yourself|\bDIY\b|family member|relative|पड़ोसी|खुद कर)/i;

const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const a = (hits.get(ip) || []).filter((t) => now - t < 3600e3);
  a.push(now);
  hits.set(ip, a);
  return a.length > 60;
}

let removed = 0;
function scrub(v) {
  if (typeof v === "string") {
    if (BAD.test(v) || OFFPLAN.test(v)) { removed++; return ""; }
    return v;
  }
  if (Array.isArray(v)) return v.map(scrub).filter((x) => x !== "");
  if (v && typeof v === "object") {
    const o = {};
    for (const k of Object.keys(v)) o[k] = scrub(v[k]);
    return o;
  }
  return v;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST" });
  const ip = String(req.headers["x-forwarded-for"] || "x").split(",")[0];
  if (limited(ip)) return res.status(429).json({ error: "Too many tries this hour. Please wait." });

  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  const prompt = String((b && b.prompt) || "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ").trim();
  if (prompt.length < 20 || prompt.length > 3500) return res.status(400).json({ error: "Prompt length not accepted." });

  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(503).json({ error: "The AI key is not set on the server yet.", setup: true });
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const body = {
    contents: [{ role: "user", parts: [{ text: prompt + "\n\nReturn only the JSON." }] }],
    generationConfig: { temperature: 0.3, responseMimeType: "application/json" },
  };
  const call = () =>
    fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, body: JSON.stringify(body), signal: AbortSignal.timeout(25000) });
  try {
    let r = await call();
    if (r.status === 400) { delete body.generationConfig.responseMimeType; r = await call(); }
    if (!r.ok) throw new Error("Gemini " + r.status);
    const data = await r.json();
    const raw = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
    const t = raw.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
    let j;
    try { j = JSON.parse(t); } catch (e) { j = JSON.parse(t.match(/\{[\s\S]*\}/)[0]); }
    removed = 0;
    const clean = scrub(j);
    return res.status(200).json({ json: clean, model, removed });
  } catch (e) {
    return res.status(502).json({ error: "The AI call failed. Try again in a minute.", detail: String(e.message).slice(0, 160) });
  }
};
