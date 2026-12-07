import test from "node:test";
import assert from "node:assert/strict";
import { buildFindUrl, parseResults, RetryableError } from "../api/_lib/pares.js";
import { classifyMatch } from "../api/_lib/match.js";
import { backoffMs, MAX_ATTEMPTS } from "../api/_lib/retry.js";

test("buildFindUrl matches the address PARES itself produced", () => {
  assert.equal(
    buildFindUrl({ text: "grana cochinilla", fromYear: 1700, toYear: 1799 }),
    "https://pares.cultura.gob.es/ParesBusquedas20/catalogo/find?nm=&texto=grana+cochinilla&anio1=1700&fechaInicio=1700--&anio2=1799&fechaFin=1799--&signaturaCompleta=S"
  );
});

test("buildFindUrl without dates, with accents", () => {
  assert.equal(
    buildFindUrl({ text: "Cristóbal Colón" }),
    "https://pares.cultura.gob.es/ParesBusquedas20/catalogo/find?nm=&texto=Crist%C3%B3bal+Col%C3%B3n"
  );
});

test("buildFindUrl ignores a half-specified date range", () => {
  assert.ok(!buildFindUrl({ text: "grana", fromYear: 1700 }).includes("anio1"));
});

// SYNTHETIC page, shaped like the layout seen on PARES. Not real HTML from the site.
const SAMPLE = `
<html><body>
<div class="results">
  <div class="rec"><a href="/ParesBusquedas20/catalogo/description/72273?nm">Correspondencia de Tomás Ruiz de Apodaca</a>
    <p>Archive: Archivo General de Indias</p><p>Dates: 1745 / 1752</p>
    <p>Reference number: CONSULADOS,400</p></div>
  <div class="rec"><a href="/ParesBusquedas20/catalogo/description/99001">Tres muestras de paños teñidos con cochinilla</a>
    <p>Archive: Archivo General de Indias</p><p>Dates: 1757-07-28</p>
    <p>Reference number: MP-TEJIDOS,36</p></div>
</div>
<div>Results 1 - 25 of 120</div>
</body></html>`;

test("parseResults reads records and total", () => {
  const { total, records } = parseResults(SAMPLE);
  assert.equal(total, 120);
  assert.equal(records.length, 2);
  assert.equal(records[0].id, "72273");
  assert.equal(records[0].archive, "Archivo General de Indias");
  assert.equal(records[0].dates, "1745 / 1752");
  assert.equal(records[0].reference, "CONSULADOS,400");
  assert.equal(records[1].reference, "MP-TEJIDOS,36");
});

test("classifyMatch catches the Graña false positive found on PARES", () => {
  const text = "N.45.- Winthuysen, Pérez Cano, Camporedondo y Cia. (14-10-1749. La Graña).";
  assert.equal(classifyMatch(text, "grana"), "fold-only");
});

test("classifyMatch accepts a real match", () => {
  assert.equal(classifyMatch("la grana fina de Oaxaca", "grana"), "exact");
  assert.equal(classifyMatch("pasta de cochinilla silvestre", "cochinilla"), "exact");
  assert.equal(classifyMatch("nada que ver", "grana"), "none");
});

test("backoff grows then caps at an hour", () => {
  assert.equal(backoffMs(1), 2 * 60 * 1000);
  assert.equal(backoffMs(2), 4 * 60 * 1000);
  assert.equal(backoffMs(20), 60 * 60 * 1000);
  assert.ok(MAX_ATTEMPTS >= 10);
});

test("RetryableError is distinguishable", () => {
  assert.ok(new RetryableError("x") instanceof Error);
});

test("buildFindUrl with an archive matches the address PARES produced", () => {
  assert.equal(
    buildFindUrl({ text: "cochinilla", archive: 10 }),
    "https://pares.cultura.gob.es/ParesBusquedas20/catalogo/find?nm=&texto=cochinilla&archivo=10&signaturaCompleta=S"
  );
});

test("PARES application-error page is retryable, not an empty result", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ status: 200, ok: true, text: async () => "<h1>Problem encountered when searching</h1><p>An application error has occurred. Please try again.</p>" });
  try {
    const { fetchPage } = await import("../api/_lib/pares.js");
    await assert.rejects(() => fetchPage("https://example.test"), RetryableError);
  } finally {
    globalThis.fetch = realFetch;
  }
});
