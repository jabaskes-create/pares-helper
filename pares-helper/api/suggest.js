// POST { topic, fromYear?, toYear? } -> suggested search terms, WITHOUT queuing anything.
// Needs only Claude, not PARES, so it works even when PARES is down.
import { requireSecret } from "./_lib/store.js";
import { askClaude } from "./_lib/planner.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!requireSecret(req, res)) return;
  const topic = String(req.body?.topic || "").trim();
  if (!topic) return res.status(400).json({ error: "topic required" });
  try {
    const plan = await askClaude(topic, Number(req.body?.fromYear) || null, Number(req.body?.toYear) || null);
    res.json({
      interpretation: plan.interpretation || "",
      anchor: String(plan.anchor || "").trim(),
      groups: (plan.term_groups || []).map((g) => ({ label: String(g.label || "terms"), terms: (g.terms || []).map(String) })),
      phrases: (plan.exact_phrases || []).map(String),
    });
  } catch (e) {
    res.status(502).json({ error: `suggesting failed: ${e.message}` });
  }
}
