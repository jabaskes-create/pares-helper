// POST { topic, fromYear?, toYear?, archives?, terms?, anchor?, interpretation? }
// If "terms" ([{label,text}], already reviewed by the user) is given, Claude is not asked again.
// Asks Claude for period vocabulary, turns it into individual PARES searches,
// and queues them. The worker (api/worker.js) runs them slowly in the background.
import { db, requireSecret } from "./_lib/store.js";
import { buildFindUrl, ARCHIVES } from "./_lib/pares.js";
import { askClaude } from "./_lib/planner.js";

const MAX_SEARCHES = 40; // total across all chosen archives

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!requireSecret(req, res)) return;

  const { topic } = req.body || {};
  const fromYear = Number(req.body?.fromYear) || null;
  const toYear = Number(req.body?.toYear) || null;
  if (!topic || !String(topic).trim()) return res.status(400).json({ error: "topic required" });

  const given = Array.isArray(req.body?.terms) ? req.body.terms : null;
  let plan = { interpretation: String(req.body?.interpretation || ""), term_groups: [], exact_phrases: [] };
  if (!given) {
    try {
      plan = await askClaude(String(topic).trim(), fromYear, toYear);
    } catch (e) {
      return res.status(502).json({ error: `planning failed: ${e.message}` });
    }
  }
  const anchor = String(req.body?.anchor || "").trim().slice(0, 40); // optional word added to every search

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
  if (given) {
    for (const t of given) add(String(t?.label || "terms").slice(0, 40), String(t?.text || "").slice(0, 80));
  } else {
    for (const g of plan.term_groups || []) for (const t of g.terms || []) add(g.label || "terms", String(t));
    for (const p of plan.exact_phrases || []) add("phrase", `"${String(p)}"`); // quote handling unverified on PARES 2.0
  }

  const searches = [];
  for (const t of terms)
    for (const a of targets)
      searches.push({
        label: t.label,
        term: (anchor ? `${t.text} ${anchor}` : t.text) + (a ? ` [${ARCHIVES[a]}]` : ""),
        archive: a,
        url: buildFindUrl({ text: anchor ? `${t.text} ${anchor}` : t.text, fromYear, toYear, archive: a }),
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
