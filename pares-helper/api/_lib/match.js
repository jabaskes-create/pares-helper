// PARES ignores accents, and treats n and ñ as the same letter, so a search
// for "grana" (cochineal dye) also returns "Graña" (a Galician place and surname).
// This checks whether a record's text really contains the searched word as written.

export function foldAccents(s) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasWord(haystack, word) {
  const re = new RegExp("(^|[^\\p{L}])" + escapeRe(word) + "(?![\\p{L}])", "u");
  return re.test(haystack);
}

// Returns "exact"   - every word appears with its original accents
//         "fold-only" - words appear only after ignoring accents (likely false match, e.g. Graña)
//         "none"    - not found even ignoring accents
export function classifyMatch(text, term) {
  const words = term
    .replace(/["“”]/g, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean);
  if (!words.length) return "none";

  const exactText = text.normalize("NFC").toLowerCase();
  const foldedText = foldAccents(text);

  const allExact = words.every((w) => hasWord(exactText, w.normalize("NFC").toLowerCase()));
  if (allExact) return "exact";

  const allFolded = words.every((w) => hasWord(foldedText, foldAccents(w)));
  return allFolded ? "fold-only" : "none";
}

// A short snippet around the first match, for showing why a record was kept.
export function snippet(text, term, radius = 60) {
  const first = term.replace(/["“”]/g, " ").split(/\s+/).filter(Boolean)[0];
  if (!first) return "";
  const i = foldAccents(text).indexOf(foldAccents(first));
  if (i < 0) return "";
  const start = Math.max(0, i - radius);
  return text.slice(start, i + first.length + radius).replace(/\s+/g, " ").trim();
}
