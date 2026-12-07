// POST { jobId }  -> cancels the waiting searches of one job
// POST { all: true } -> cancels every waiting search in every job
// Finished searches and their records are kept; cancelled ones are simply never tried again.
import { db, requireSecret } from "./_lib/store.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!requireSecret(req, res)) return;
  const { jobId, all } = req.body || {};
  if (!jobId && !all) return res.status(400).json({ error: "jobId or all required" });

  const store = db();
  let q = store.collection("searches").where("state", "==", "pending");
  if (!all) q = q.where("jobId", "==", jobId);
  const snap = await q.get();

  let cancelled = 0;
  for (let i = 0; i < snap.docs.length; i += 400) {
    const batch = store.batch();
    for (const d of snap.docs.slice(i, i + 400)) {
      batch.update(d.ref, { state: "cancelled", nextTryAt: null });
      cancelled++;
    }
    await batch.commit();
  }
  res.json({ cancelled });
}
