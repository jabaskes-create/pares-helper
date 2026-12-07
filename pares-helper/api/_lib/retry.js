// Backoff for PARES errors. PARES fails in bursts (502s that last minutes),
// so retry slowly instead of hammering it.
export const MAX_ATTEMPTS = 12;

const MINUTE = 60 * 1000;

// attempts = number of failures so far (1 = first failure).
// 4, 8, 16, 32, 60, 60... minutes would be too slow early on; start gentler.
export function backoffMs(attempts) {
  const n = Math.max(1, attempts);
  return Math.min(60 * MINUTE, 2 ** (n - 1) * 2 * MINUTE); // 2, 4, 8, 16, 32, 60 min cap
}

// Spread requests out so we are polite even when PARES is healthy.
export const MIN_GAP_MS = 20 * 1000;
