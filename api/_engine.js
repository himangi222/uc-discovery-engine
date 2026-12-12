// Shared engine logic: builds the prompt, calls Gemini, and checks the answer.
// Used by api/analyze.js (live tool) and engine/run_batch.mjs (bulk run).
const CODEBOOK = require("../public/data/codebook.json"); // static require so Vercel bundles it
const VALID = new Set(CODEBOOK.map((c) => c.code));
const STAGES = [
  "1 Need & consideration",
  "2 Booking & availability",
  "3 Service day",
  "4 After service & recovery",
  "5 Long-term relationship",
];
const BEHAVIOURS = [
  "Repeat - stated actual",
  "Repeat - stated intent",
  "Churn - stated",
  "Switched to alternative",
  "Workaround / DIY",
  "Alternative recommended (not personal)",
  "None stated",
];

function buildPrompt() {
  const codes = CODEBOOK.map((c) => `${c.code} | ${c.label} | ${c.definition}`).join("\n");
  return `You are a careful research coder for a study of why customers do or do not book Urban Company (home services, India) again within 90 days.
You will be given ONE public post (review, comment or forum post). Code it using ONLY the codebook below.

CODEBOOK (code | label | definition):
${codes}

RULES
- Pick 1 to 4 codes, most important first. Only use codes the text clearly supports. If nothing fits, use X3.
- For every code give "evidence": an EXACT short quote (max 15 words) copied from the post. Never invent or paraphrase a quote.
- "behaviour" must be one of: ${BEHAVIOURS.join(" | ")}. Use "Repeat - stated actual" only if the writer says they used it repeatedly; a stated plan is "Repeat - stated intent". A complaint is NOT churn unless they say they stopped, uninstalled, or will not use it.
- "journey_stage" must be one of: ${STAGES.join(" | ")}.
- "sentiment" is Positive, Negative, Mixed or Neutral.
- "in_scope" is false if the writer is a service worker, only asks a question without having booked, is about a Native product purchase, or the service is not available in their area. Otherwise true.
- "not_observable": say in one sentence what this post CANNOT tell us (for example, whether they rebooked within 90 days).
- Never guess the city, household type or how they found Urban Company. Use "not stated" unless the text says so.
- Do not give advice. Do not add facts that are not in the post.

Return ONLY JSON with this shape:
{"sentiment":"","journey_stage":"","behaviour":"","in_scope":true,"codes":[{"code":"","evidence":""}],"city":"not stated","household":"not stated","how_found_uc":"not stated","not_observable":"","confidence":"high|medium|low"}`;
}

function parseJson(text) {
  const t = String(text || "").replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(t);
  } catch (e) {
    const m = t.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]);
    throw new Error("Model did not return JSON");
  }
}

async function callGemini(postText, opts = {}) {
  const key = opts.apiKey || process.env.GEMINI_API_KEY;
  if (!key) {
    const e = new Error("NO_KEY");
    e.code = "NO_KEY";
    throw e;
  }
  const model = opts.model || process.env.GEMINI_MODEL || "gemini-3.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const base = {
    systemInstruction: { parts: [{ text: buildPrompt() }] },
    contents: [{ role: "user", parts: [{ text: "POST:\n" + postText }] }],
  };
  const attempt = async (withJsonMode) => {
    const body = { ...base, generationConfig: { temperature: 0 } };
    if (withJsonMode) body.generationConfig.responseMimeType = "application/json";
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(body),
    });
  };
  const t0 = Date.now();
  let res = await attempt(true);
  if (res.status === 400) res = await attempt(false); // some models reject JSON mode
  // Busy or rate-limited? Wait a little and try again (up to 3 more times).
  for (const wait of [1500, 3500, 6000]) {
    if (![429, 500, 502, 503, 504].includes(res.status)) break;
    await new Promise((r) => setTimeout(r, wait));
    res = await attempt(true);
  }
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    const e = new Error("Gemini error " + res.status + ": " + detail);
    e.status = res.status;
    throw e;
  }
  const data = await res.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const raw = parts.map((p) => p.text || "").join("");
  const parsed = parseJson(raw);
  return { result: validate(parsed, postText), model, latency_ms: Date.now() - t0 };
}

// Guardrail: keep only valid codes whose quote really appears in the post.
function validate(p, postText) {
  const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
  const hay = norm(postText);
  const kept = [];
  const dropped = [];
  for (const c of Array.isArray(p.codes) ? p.codes : []) {
    const code = String(c.code || "").toUpperCase();
    const ev = norm(c.evidence).replace(/[.…]+$/, "");
    if (!VALID.has(code)) {
      dropped.push({ code, reason: "not in codebook" });
    } else if (!ev || !hay.includes(ev)) {
      dropped.push({ code, reason: "quote not found in the post" });
    } else if (!kept.find((k) => k.code === code)) {
      kept.push({ code, evidence: c.evidence });
    }
  }
  const pick = (v, list, d) => (list.includes(v) ? v : d);
  return {
    sentiment: pick(p.sentiment, ["Positive", "Negative", "Mixed", "Neutral"], "Neutral"),
    journey_stage: pick(p.journey_stage, STAGES, "Unclear"),
    behaviour: pick(p.behaviour, BEHAVIOURS, "None stated"),
    in_scope: p.in_scope !== false,
    codes: kept.slice(0, 4),
    dropped_codes: dropped,
    city: p.city || "not stated",
    household: p.household || "not stated",
    how_found_uc: p.how_found_uc || "not stated",
    not_observable: p.not_observable || "",
    confidence: pick(p.confidence, ["high", "medium", "low"], "low"),
  };
}

module.exports = { callGemini, validate, buildPrompt, CODEBOOK, STAGES, BEHAVIOURS };
