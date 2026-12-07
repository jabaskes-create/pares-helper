// POST { topic, fromYear?, toYear? }
// Asks Claude for period vocabulary, turns it into individual PARES searches,
// and queues them. The worker (api/worker.js) runs them slowly in the background.
import { db, requireSecret } from "./_lib/store.js";
import { buildFindUrl, ARCHIVES } from "./_lib/pares.js";

const MAX_SEARCHES = 40; // total across all chosen archives

const PROMPT = `You help search PARES (Portal de Archivos Españoles) for historical documents.
Facts: PARES ignores case and accents and treats n and ñ as the same letter; it has no wildcards, so list spelling and plural variants explicitly; several words in one search must ALL appear, so give single words (or very short phrases) and each will be searched separately; descriptions are in Spanish.
Return ONLY JSON: {"interpretation":"one sentence","term_groups":[{"label":"short","terms":["single Spanish words, period spellings included"]}],"exact_phrases":["formulaic phrases"]}
Give 3-5 groups with 3-6 terms each. Do not invent document titles or signaturas.`;

async function askClaude(topic, fromYear, toYear) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-sonnet-5-5",
      max_tokens: 1500,
      messages: [
        {
          role: "user",
          content: `${PROMPT}\n\nTopic: ${topic}${fromYear || toYear ? `\nDates: ${fromYear || "?"} to ${toYear || "?"}` : ""}`,
        },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Claude API ${res.status}`);
  const data = await res.json();
  const text = (data.content || []).map((c) => c.text || "").join("");
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("Claude returned no JSON");
  return JSON.parse(m[0]);
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!requireSecret(req, res)) return;

  const { topic } = req.body || {};
  const fromYear = Number(req.body?.fromYear) || null;
  const toYear = Number(req.body?.toYear) || null;
  if (!topic || !String(topic).trim()) return res.status(400).json({ error: "topic required" });

  let plan;
  try {
    plan = await askClaude(String(topic).trim(), fromYear, toYear);
  } catch (e) {
    return res.status(502).json({ error: `planning failed: ${e.message}` });
  }

  // Optional archive limit: each term is searched once per chosen archive.
  const archives = [...new Set((Array.isArray(req.body?.archives) ? req.body.archives : []).map(Number))].filter((c) => ARCHIVES[c]);
  const targets = archives.length ? archives : [null];
  const maxTerms = Math.floor(MAX_SEARCHES / targets.length);

  const seen = new Set();
  const terms = [];
  const add = (label, text) => {
    const key = text.toLowerCase().normalize("NFC");
    if (!text.trim() || seen.has(key) || terms.length >= maxTerms) return;
    seen.add(key);
    terms.push({ label, text });
  };
  for (const g of plan.term_groups || []) for (const t of g.terms || []) add(g.label || "terms", String(t));
  for (const p of plan.exact_phrases || []) add("phrase", `"${String(p)}"`); // quote handling unverified on PARES 2.0

  const searches = [];
  for (const t of terms)
    for (const a of targets)
      searches.push({
        label: t.label,
        term: a ? `${t.text} [${ARCHIVES[a]}]` : t.text,
        archive: a,
        url: buildFindUrl({ text: t.text, fromYear, toYear, archive: a }),
      });

  const store = db();
  const jobRef = store.collection("jobs").doc();
  await jobRef.set({
    topic: String(topic).trim(),
    fromYear,
    toYear,
    archives,
    interpretation: plan.interpretation || "",
    createdAt: Date.now(),
    searchCount: searches.length,
  });
  const batch = store.batch();
  const now = Date.now();
  searches.forEach((s, i) => {
    batch.set(store.collection("searches").doc(), {
      jobId: jobRef.id,
      ...s,
      state: "pending",
      attempts: 0,
      nextTryAt: now + i * 1000, // worker still enforces its own gap
      total: null,
      records: [],
      error: null,
    });
  });
  await batch.commit();
  res.json({ jobId: jobRef.id, queued: searches.length, interpretation: plan.interpretation || "" });
}
