# PARES Helper (prototype)

Type a historical topic. Claude plans single-word Spanish searches, a Vercel worker runs them
one at a time against PARES (Spanish state archives portal), retries when PARES returns 502,
caches results, and merges everything into one list. You can close the page and come back.

## Why it works this way (observed Dec 2026)
- PARES works in bursts and fails in bursts (502 Bad Gateway), and a search can take 10-20 s.
- Several words in one search must ALL appear, so words are searched separately.
- PARES treats n and ñ as the same: "grana" (cochineal) also returns "Graña" (a place/surname).
  `api/_lib/match.js` flags records whose text only matches that way.
- The date filter keeps any record whose date range overlaps yours.

## Setup
1. `npm install`
2. Firebase: create a service account key; Firestore needs no manual indexes.
3. Vercel environment variables:
   - `FIREBASE_SERVICE_ACCOUNT` (the JSON, one line)
   - `ANTHROPIC_API_KEY`
   - `APP_SECRET` (you type this into the page)
   - `CRON_SECRET` (random string)
4. cron-job.org: every 1 minute, GET `https://<your-app>.vercel.app/api/worker`
   with header `Authorization: Bearer <CRON_SECRET>`.
5. `npm test` runs the offline tests.

## Not finished / not verified
- **Unverified: PARES may refuse requests from Vercel's servers.** Untested because PARES was down.
  First real check: call `/api/worker` once and look at the response.
- The results parser is written from the page layout seen in a browser, not from raw HTML.
  Validate against a saved real page first (`parseResults` in `api/_lib/pares.js`).
- Only the first page of results (25) is read per search. Pagination and the 100-per-page option are TODO.
- Digitization is not checked yet. Plan: open each record, use `parseDescription` plus
  `classifyMatch` to drop false matches and record digitization.
- Quoted exact phrases are sent as `"..."`; whether PARES 2.0 honors quotes is unverified.
- Auth is a shared secret, not Firebase Auth.
