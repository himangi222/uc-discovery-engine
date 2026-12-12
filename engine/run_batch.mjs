// Bulk run: codes every post in public/data/corpus.json with Gemini and writes
// engine/gemini_coded.json plus a comparison with the human/Claude-coded labels.
// Usage:  GEMINI_API_KEY=your_key node engine/run_batch.mjs [limit]
import { createRequire } from "module";
import fs from "fs";
const require = createRequire(import.meta.url);
const { callGemini } = require("../api/_engine.js");
const corpus = JSON.parse(fs.readFileSync("public/data/corpus.json", "utf8"));
const limit = Number(process.argv[2]) || corpus.length;
const out = [];
let agreePrimary = 0, agreeAny = 0, sentOK = 0, n = 0, fail = 0;
for (const r of corpus.slice(0, limit)) {
  try {
    const { result } = await callGemini(r.text.slice(0, 1500));
    const g = result.codes.map((c) => c.code);
    out.push({ id: r.id, gemini: result, reference_codes: r.codes });
    n++;
    if (g[0] && g[0] === r.codes[0]) agreePrimary++;
    if (g.some((c) => r.codes.includes(c))) agreeAny++;
    if (result.sentiment === r.sentiment) sentOK++;
    console.log(r.id, g.join(";"), "| ref:", r.codes.join(";"));
  } catch (e) {
    fail++;
    console.log(r.id, "FAILED", String(e.message).slice(0, 80));
  }
  await new Promise((s) => setTimeout(s, 700)); // stay under rate limits
}
const summary = {
  coded: n, failed: fail,
  primary_code_agreement_with_reference: n ? +(agreePrimary / n).toFixed(3) : null,
  any_code_overlap: n ? +(agreeAny / n).toFixed(3) : null,
  sentiment_agreement: n ? +(sentOK / n).toFixed(3) : null,
  note: "Reference = Claude-assisted coding in the workbook, NOT human ground truth. Use your 20 hand labels for the real check.",
};
fs.writeFileSync("engine/gemini_coded.json", JSON.stringify({ summary, items: out }, null, 1));
console.log(summary);
