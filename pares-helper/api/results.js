// GET ?jobId=...  -> progress plus one merged, de-duplicated list.
// Records found by more searches rank higher.
import { db, requireSecret } from "./_lib/store.js";

export default async function handler(req, res) {
  if (!requireSecret(req, res)) return;
  const store = db();
  const jobId = req.query.jobId;

  if (!jobId) {
    const jobs = await store.collection("jobs").orderBy("createdAt", "desc").limit(20).get();
    return res.json({ jobs: jobs.docs.map((d) => ({ id: d.id, ...d.data() })) });
  }

  const job = await store.collection("jobs").doc(jobId).get();
  if (!job.exists) return res.status(404).json({ error: "not found" });

  const snap = await store.collection("searches").where("jobId", "==", jobId).get();
  const searches = snap.docs.map((d) => d.data());

  const merged = new Map();
  for (const s of searches) {
    for (const r of s.records || []) {
      const m = merged.get(r.id) || { ...r, foundBy: [] };
      m.foundBy.push(s.term);
      merged.set(r.id, m);
    }
  }
  const records = [...merged.values()].sort(
    (a, b) => b.foundBy.length - a.foundBy.length || a.archive.localeCompare(b.archive)
  );

  const count = (st) => searches.filter((s) => s.state === st).length;
  res.json({
    job: { id: job.id, ...job.data() },
    progress: { pending: count("pending"), done: count("done"), failed: count("failed"), cancelled: count("cancelled"), total: searches.length },
    searches: searches.map((s) => ({
      term: s.term,
      state: s.state,
      total: s.total,
      attempts: s.attempts,
      error: s.error,
      nextTryAt: s.nextTryAt || null,
    })),
    records,
  });
}
