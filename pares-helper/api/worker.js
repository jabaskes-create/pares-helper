// Called by cron-job.org every minute: GET /api/worker with  Authorization: Bearer <CRON_SECRET>
// Runs at most ONE search per call, so PARES sees slow, polite traffic.
import crypto from "node:crypto";
import { db } from "./_lib/store.js";
import { fetchPage, parseResults, RetryableError } from "./_lib/pares.js";
import { backoffMs, MAX_ATTEMPTS, MIN_GAP_MS } from "./_lib/retry.js";

const CACHE_MS = 7 * 24 * 3600 * 1000;
const LEASE_MS = 5 * 60 * 1000;

export default async function handler(req, res) {
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: "unauthorized" });
  }
  const store = db();
  const now = Date.now();

  // politeness: skip if we hit PARES very recently
  const meta = await store.collection("meta").doc("worker").get();
  if (meta.exists && now - (meta.data().lastFetchAt || 0) < MIN_GAP_MS) return res.json({ skipped: "too soon" });

  const snap = await store.collection("searches").where("nextTryAt", "<=", now).orderBy("nextTryAt").limit(1).get();
  if (snap.empty) return res.json({ idle: true });

  const doc = snap.docs[0];
  const s = doc.data();
  await doc.ref.update({ nextTryAt: now + LEASE_MS }); // lease so two workers don't take the same search

  const key = crypto.createHash("sha1").update(s.url).digest("hex");
  const cacheRef = store.collection("cache").doc(key);
  const cached = await cacheRef.get();
  const usable = (c) => c.total !== null || (c.records && c.records.length > 0); // ignore old empty, unexplained entries
  if (cached.exists && now - cached.data().fetchedAt < CACHE_MS && usable(cached.data())) {
    const c = cached.data();
    await doc.ref.update({ state: "done", nextTryAt: null, total: c.total, records: c.records, fromCache: true, error: null });
    return res.json({ done: doc.id, fromCache: true });
  }

  const stillWanted = async () => (await doc.ref.get()).data()?.state === "pending";

  try {
    await store.collection("meta").doc("worker").set({ lastFetchAt: Date.now() }, { merge: true });
    const html = await fetchPage(s.url);
    const parsed = parseResults(html);
    if (parsed.total === null && parsed.records.length === 0) {
      throw new RetryableError("Page had no results and no result count (probably an error page)");
    }
    await cacheRef.set({ fetchedAt: Date.now(), total: parsed.total, records: parsed.records });
    if (!(await stillWanted())) return res.json({ cancelled: doc.id });
    await doc.ref.update({
      state: "done",
      nextTryAt: null,
      total: parsed.total,
      records: parsed.records,
      fromCache: false,
      error: null,
    });
    return res.json({ done: doc.id, total: parsed.total });
  } catch (e) {
    if (!(await stillWanted())) return res.json({ cancelled: doc.id });
    const attempts = (s.attempts || 0) + 1;
    if (e instanceof RetryableError && attempts < MAX_ATTEMPTS) {
      await doc.ref.update({ attempts, nextTryAt: Date.now() + backoffMs(attempts), error: e.message });
      return res.json({ retryLater: doc.id, attempts, error: e.message });
    }
    await doc.ref.update({ state: "failed", nextTryAt: null, attempts, error: e.message });
    return res.json({ failed: doc.id, error: e.message });
  }
}
