// Asks Claude for Spanish search vocabulary for a topic. Shared by api/suggest.js and api/plan.js.
const PROMPT = `You help search PARES (Portal de Archivos Españoles) for historical documents.
Facts: PARES ignores case and accents and treats n and ñ as the same letter; it has no wildcards, so list spelling and plural variants explicitly; several words in one search must ALL appear, so give single words (or very short phrases) and each will be searched separately; descriptions are in Spanish.
Return ONLY JSON: {"interpretation":"one sentence","anchor":"ONE word that should appear in relevant records, usually the main place or subject, or empty string","term_groups":[{"label":"short","terms":["single Spanish words, period spellings included"]}],"exact_phrases":["formulaic phrases"]}
Give 3-5 groups with 3-6 terms each. Do not invent document titles or signaturas.`;

export async function askClaude(topic, fromYear, toYear) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-sonnet-5-5",
      max_tokens: 1500,
      messages: [
        {
          role: "user",
          content: `${PROMPT}\n\nTopic: ${topic}${fromYear || toYear ? `\nDates: ${fromYear || "?"} to ${toYear || "?"}` : ""}`,
        },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Claude API ${res.status}`);
  const data = await res.json();
  const text = (data.content || []).map((c) => c.text || "").join("");
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("Claude returned no JSON");
  return JSON.parse(m[0]);
}
