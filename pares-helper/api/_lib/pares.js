import * as cheerio from "cheerio";

export const BASE = "https://pares.cultura.gob.es/ParesBusquedas20/catalogo";

export class RetryableError extends Error {}

const enc = (s) => encodeURIComponent(s).replace(/%20/g, "+");

// Address format seen on PARES 2.0 (December 2026):
//   find?nm=&texto=grana+cochinilla&anio1=1700&fechaInicio=1700--&anio2=1799&fechaFin=1799--&signaturaCompleta=S
// Note: several words are combined with AND. Search words one at a time for wider nets.
// Archive codes read from PARES's own advanced-search form (Dec 2026).
// Address seen for one archive: find?nm=&texto=cochinilla&archivo=10&signaturaCompleta=S
export const ARCHIVES = {
  10: "Archivo General de Indias",
  2: "Archivo General de Simancas",
  9: "Archivo Histórico Nacional",
};

export function buildFindUrl({ text, fromYear, toYear, archive }) {
  if (!text || !text.trim()) throw new Error("text is required");
  let url = `${BASE}/find?nm=&texto=${enc(text.trim())}`;
  const ok = (y) => Number.isInteger(y) && y >= 500 && y <= 2100;
  const hasDates = ok(fromYear) && ok(toYear);
  const code = Number(archive);
  const hasArchive = Number.isInteger(code) && code > 0;
  if (hasDates) url += `&anio1=${fromYear}&fechaInicio=${fromYear}--&anio2=${toYear}&fechaFin=${toYear}--`;
  if (hasArchive) url += `&archivo=${code}`;
  if (hasDates || hasArchive) url += "&signaturaCompleta=S";
  return url;
}

export function descriptionUrl(id) {
  return `${BASE}/description/${id}`;
}

// Polite, honest fetch. PARES is slow (10-20 s) and sometimes returns 502.
export async function fetchPage(url, { timeoutMs = 25000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        "user-agent": "pares-helper (personal research tool; low volume, cached)",
        "accept-language": "en,es;q=0.8",
      },
    });
    if (res.status >= 500 || res.status === 429) {
      throw new RetryableError(`PARES returned HTTP ${res.status}`);
    }
    if (!res.ok) throw new Error(`PARES returned HTTP ${res.status}`);
    const html = await res.text();
    if (/Bad Gateway/i.test(html.slice(0, 2000)) && !/Results Page/i.test(html)) {
      throw new RetryableError("PARES returned a Bad Gateway page");
    }
    // PARES sometimes answers 200 with its own error page; that is not "no results".
    if (/An application error has occurred|Problem encountered when searching/i.test(html)) {
      throw new RetryableError("PARES returned an application error page");
    }
    return html;
  } catch (e) {
    if (e instanceof RetryableError) throw e;
    if (e.name === "AbortError") throw new RetryableError("PARES timed out");
    throw new RetryableError(`Network error: ${e.message}`);
  } finally {
    clearTimeout(timer);
  }
}

function labelValue(text, label, stops) {
  const stop = stops.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const re = new RegExp(`${label}\\s*(.*?)\\s*(?:${stop}|$)`);
  const m = text.match(re);
  return m ? m[1].trim() : "";
}

// Reads a results page. Written against the layout seen in December 2026
// (records link to /catalogo/description/<id>, followed by "Archive:", "Dates:",
// "Reference number:"). Not yet validated against raw HTML from the live site.
export function parseResults(html) {
  const $ = cheerio.load(html);
  const bodyText = $("body").text().replace(/\s+/g, " ");

  let total = null;
  const tm = bodyText.match(/Results\s+(?:\d+\s*-\s*\d+\s+of\s+)?(\d+)/i);
  if (tm) total = Number(tm[1]);

  const idOf = (href) => {
    const m = (href || "").match(/\/catalogo\/description\/(\d+)/);
    return m ? m[1] : null;
  };

  const records = new Map();
  $("a[href*='/catalogo/description/']").each((_, a) => {
    const id = idOf($(a).attr("href"));
    if (!id) return;
    const title = $(a).text().replace(/\s+/g, " ").trim();
    const rec = records.get(id) || { id, title: "", url: descriptionUrl(id), _node: a };
    if (title.length > rec.title.length) rec.title = title;
    records.set(id, rec);
  });

  const out = [];
  for (const rec of records.values()) {
    // climb to the largest ancestor that contains only this record's link
    let cur = $(rec._node);
    while (cur.parent().length) {
      const p = cur.parent();
      const ids = new Set();
      p.find("a[href*='/catalogo/description/']").each((_, x) => {
        const i = idOf($(x).attr("href"));
        if (i) ids.add(i);
      });
      if (ids.size > 1) break;
      cur = p;
    }
    const text = cur.text().replace(/\s+/g, " ");
    const stops = ["Dates:", "Reference number:", "Archive:", "Results ", "Filter by"];
    out.push({
      id: rec.id,
      title: rec.title,
      url: rec.url,
      archive: labelValue(text, "Archive:", stops),
      dates: labelValue(text, "Dates:", stops),
      reference: labelValue(text, "Reference number:", stops).replace(/\s*\[Original reference number\]/, ""),
    });
  }
  return { total, records: out };
}

// Plain text of a record's description page, for checking where a search word matched.
export function parseDescription(html) {
  const $ = cheerio.load(html);
  $("script,style,nav").remove();
  const text = $("body").text().replace(/\s+/g, " ").trim();
  const digitized = /View Images|Ver imágenes|Ver imagenes/i.test(text);
  return { text, digitizedHint: digitized };
}
