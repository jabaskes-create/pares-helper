import React, { useEffect, useMemo, useRef, useState } from "react";

const css = `
body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#faf8f5;color:#241f1a}
main{max-width:760px;margin:0 auto;padding:20px 16px 60px}
h1{font:600 1.5rem Georgia,serif;margin:8px 0}
input,textarea{width:100%;font:inherit;padding:10px;border:1px solid #ddd3c6;border-radius:10px;box-sizing:border-box}
input[type=checkbox]{width:auto;margin-right:8px}
button{font:inherit;padding:12px;border-radius:10px;border:0;background:#8a2b2b;color:#fff;font-weight:600;width:100%;margin-top:12px}
button.small{width:auto;padding:4px 10px;margin:0 0 0 8px;font-size:.85rem;background:#e9e0d3;color:#241f1a;font-weight:500}
.row{display:flex;gap:10px}.row>*{flex:1}
.card{background:#fff;border:1px solid #e4ddd3;border-radius:12px;padding:10px 14px;margin:8px 0}
.mute{color:#6b625a;font-size:.9rem}
.tag{display:inline-block;background:#f1ebe2;border-radius:999px;padding:1px 8px;font-size:.8rem;margin:2px 4px 0 0}
.filter{background:#fff;border:1px solid #e4ddd3;border-radius:12px;padding:10px 14px;margin:12px 0}
.filter label{display:block;padding:3px 0;cursor:pointer}
h2{font:600 1.05rem Georgia,serif;margin:22px 0 4px}
h2 .n{display:inline-block;background:#8a2b2b;color:#fff;border-radius:999px;width:1.5em;height:1.5em;line-height:1.5em;text-align:center;font:600 .85rem system-ui;margin-right:8px}
.field{display:block;font-weight:600;margin:12px 0 4px}
.note{background:#fff3cd;border:1px solid #e6cf85;border-radius:10px;padding:8px 12px;margin:10px 0}
`;

async function api(path, secret, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { "content-type": "application/json", "x-app-secret": secret } });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
  return res.json();
}

const archiveOf = (r) => r.archive || "Unknown archive";

export default function App() {
  const [secret, setSecret] = useState(() => localStorage.getItem("pares-secret") || "");
  const [topic, setTopic] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [jobId, setJobId] = useState(() => localStorage.getItem("pares-job") || "");
  const [data, setData] = useState(null);
  const [msg, setMsg] = useState("");
  const [limit, setLimit] = useState([]); // archive codes to search; empty = all archives
  const [picked, setPicked] = useState([]); // archive names; empty = show all
  const [recent, setRecent] = useState([]); // earlier jobs, newest first
  const [review, setReview] = useState(null); // suggested terms awaiting review
  const [custom, setCustom] = useState("");
  const timer = useRef(null);
  const topicRef = useRef(null);

  async function loadRecent() {
    try {
      const r = await api("/api/results", secret);
      setRecent(r.jobs || []);
      if (!(r.jobs || []).length) setMsg("No earlier searches found.");
    } catch (e) {
      setMsg(e.message);
    }
  }
  async function cancel(all) {
    if (!window.confirm(all ? "Cancel ALL waiting searches in every job?" : "Cancel the waiting searches of this job?")) return;
    try {
      const r = await api("/api/cancel", secret, { method: "POST", body: JSON.stringify(all ? { all: true } : { jobId }) });
      setMsg(`Cancelled ${r.cancelled} waiting searches.`);
    } catch (e) {
      setMsg(e.message);
    }
  }
  function openJob(id) {
    localStorage.setItem("pares-job", id);
    setPicked([]);
    setData(null);
    setJobId(id);
  }

  useEffect(() => {
    if (!jobId || !secret) return;
    const load = async () => {
      try {
        setData(await api(`/api/results?jobId=${jobId}`, secret));
      } catch (e) {
        setMsg(e.message);
      }
    };
    load();
    timer.current = setInterval(load, 20000);
    return () => clearInterval(timer.current);
  }, [jobId, secret]);

  async function suggest() {
    if (!secret.trim()) return setMsg("Enter your access code first (the box at the top).");
    if (!topic.trim()) {
      topicRef.current?.focus();
      return setMsg("Type what you are researching in box 1 first, for example: repartimiento de mercancías in Oaxaca.");
    }
    setMsg("Asking Claude for search words… this takes about 10 seconds.");
    localStorage.setItem("pares-secret", secret);
    try {
      const r = await api("/api/suggest", secret, { method: "POST", body: JSON.stringify({ topic, fromYear: from, toYear: to }) });
      setReview({
        interpretation: r.interpretation,
        anchor: r.anchor || "",
        groups: [
          ...r.groups.map((g) => ({ label: g.label, terms: g.terms.map((t) => ({ text: t, on: true })) })),
          ...(r.phrases.length ? [{ label: "phrases (quote handling untested)", terms: r.phrases.map((t) => ({ text: `"${t}"`, on: false })) }] : []),
        ],
      });
      setMsg("Review the terms below, untick any you don't want, then queue.");
    } catch (e) {
      setMsg(e.message);
    }
  }

  const toggleTerm = (gi, ti) =>
    setReview((r) => ({ ...r, groups: r.groups.map((g, i) => (i !== gi ? g : { ...g, terms: g.terms.map((t, j) => (j !== ti ? t : { ...t, on: !t.on })) })) }));

  function addCustom() {
    const words = custom.split(",").map((w) => w.trim()).filter(Boolean);
    if (!words.length) return;
    setReview((r) => {
      const has = r.groups.findIndex((g) => g.label === "my terms");
      const added = words.map((text) => ({ text, on: true }));
      if (has >= 0) return { ...r, groups: r.groups.map((g, i) => (i === has ? { ...g, terms: [...g.terms, ...added] } : g)) };
      return { ...r, groups: [...r.groups, { label: "my terms", terms: added }] };
    });
    setCustom("");
  }

  const chosen = review ? review.groups.flatMap((g) => g.terms.filter((t) => t.on).map((t) => ({ label: g.label, text: t.text }))) : [];

  // address that opens one term in PARES itself (one archive only when exactly one is ticked)
  const parseUrl = (text) => {
    const w = [review?.anchor, text].filter(Boolean).join(" ").trim();
    let u = `https://pares.cultura.gob.es/ParesBusquedas20/catalogo/find?nm=&texto=${encodeURIComponent(w).replace(/%20/g, "+")}`;
    if (limit.length === 1) u += `&archivo=${limit[0]}&signaturaCompleta=S`;
    return u;
  };

  async function queue() {
    setMsg("Queuing searches…");
    try {
      const r = await api("/api/plan", secret, {
        method: "POST",
        body: JSON.stringify({ topic, fromYear: from, toYear: to, archives: limit, terms: chosen, anchor: review.anchor, interpretation: review.interpretation }),
      });
      localStorage.setItem("pares-job", r.jobId);
      setPicked([]);
      setReview(null);
      setJobId(r.jobId);
      setMsg(`Queued ${r.queued} searches. You can close this page; they run in the background.`);
    } catch (e) {
      setMsg(e.message);
    }
  }

  const records = data?.records || [];

  // archives present in the results, with counts, biggest first
  const archives = useMemo(() => {
    const m = new Map();
    for (const r of records) m.set(archiveOf(r), (m.get(archiveOf(r)) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [records]);

  const shown = useMemo(
    () => (picked.length ? records.filter((r) => picked.includes(archiveOf(r))) : records),
    [records, picked]
  );

  const toggle = (name) =>
    setPicked((p) => (p.includes(name) ? p.filter((x) => x !== name) : [...p, name]));

  // what the worker has been running into: error text -> how many searches, plus next retry time
  const status = useMemo(() => {
    const list = data?.searches || [];
    const errs = new Map();
    let tries = 0;
    let next = null;
    for (const x of list) {
      tries += x.attempts || 0;
      if (x.state === "pending" && x.error) errs.set(x.error, (errs.get(x.error) || 0) + 1);
      if (x.state === "pending" && x.nextTryAt && (next === null || x.nextTryAt < next)) next = x.nextTryAt;
    }
    return { tries, errs: [...errs.entries()], next };
  }, [data]);

  const p = data?.progress;
  return (
    <main>
      <style>{css}</style>
      <h1>PARES Helper</h1>
      <p className="mute">
        Searches the Spanish state archives (PARES) for you, slowly and in the background, so you never have to wait on PARES.
        The order: <b>1</b> describe your topic, <b>2</b> pick the words to search, <b>3</b> wait, <b>4</b> read the results.
      </p>

      <label className="field" htmlFor="secret">Access code <span className="mute">(saved on this device)</span></label>
      <input id="secret" type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} />

      <h2><span className="n">1</span>What are you researching?</h2>
      <p className="mute" style={{ margin: "0 0 6px" }}>Describe it in plain English or Spanish. Claude turns it into Spanish search words in the next step.</p>
      <textarea ref={topicRef} rows={3} placeholder="Example: repartimiento de mercancías in Oaxaca" value={topic} onChange={(e) => setTopic(e.target.value)} />

      <div className="filter">
        <b>Optional: narrow it down</b>
        <div className="row" style={{ marginTop: 8 }}>
          <input inputMode="numeric" placeholder="From year (e.g. 1700)" value={from} onChange={(e) => setFrom(e.target.value)} />
          <input inputMode="numeric" placeholder="To year (e.g. 1799)" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="mute" style={{ marginTop: 8 }}>Search only in these archives (tick none to search all of them):</div>
        {[[10, "Archivo General de Indias"], [2, "Archivo General de Simancas"], [9, "Archivo Histórico Nacional"]].map(([code, name]) => (
          <label key={code}>
            <input type="checkbox" checked={limit.includes(code)} onChange={() => setLimit((l) => (l.includes(code) ? l.filter((x) => x !== code) : [...l, code]))} /> {name}
          </label>
        ))}
      </div>

      <button onClick={suggest}>Next: suggest search words</button>
      {msg && <div className="note">{msg}</div>}

      {review && (
        <>
          <h2><span className="n">2</span>Choose the words to search</h2>
          <p className="mute" style={{ margin: "0 0 6px" }}>
            Each ticked word becomes one search in PARES. Untick words you don't want, or add your own. "Open in PARES" tries a word by hand.
          </p>
          <div className="filter">
            {review.interpretation && <p className="mute" style={{ marginTop: 0 }}>Claude understood: {review.interpretation}</p>}
            <label className="field" style={{ marginTop: 0 }}>Word every search must also contain <span className="mute">(clear the box to turn off)</span></label>
            <input value={review.anchor} onChange={(e) => setReview({ ...review, anchor: e.target.value })} />
            {review.groups.map((g, gi) => (
              <div key={g.label + gi} style={{ marginTop: 12 }}>
                <b>{g.label}</b>
                {g.terms.map((t, ti) => (
                  <label key={t.text + ti}>
                    <input type="checkbox" checked={t.on} onChange={() => toggleTerm(gi, ti)} />
                    {t.text}{" "}
                    <a href={parseUrl(t.text)} target="_blank" rel="noopener noreferrer" className="mute">open in PARES</a>
                  </label>
                ))}
              </div>
            ))}
            <div className="row" style={{ marginTop: 12 }}>
              <input placeholder="Add your own words, separated by commas" value={custom} onChange={(e) => setCustom(e.target.value)} />
              <button className="small" style={{ margin: 0, flex: "0 0 auto" }} onClick={addCustom}>Add</button>
            </div>
          </div>
          <button onClick={queue} disabled={!chosen.length}>
            Next: start {chosen.length} search{chosen.length === 1 ? "" : "es"}{limit.length > 1 ? ` in each of ${limit.length} archives` : ""}
          </button>
          <button className="small" style={{ marginLeft: 0, marginTop: 8 }} onClick={() => setReview(null)}>Start over</button>
        </>
      )}

      <p className="mute" style={{ marginTop: 22 }}>
        Earlier searches:{" "}
        <button className="small" style={{ marginLeft: 0 }} onClick={loadRecent}>Show recent</button>
        {jobId && <button className="small" onClick={() => cancel(false)}>Cancel the one below</button>}
        <button className="small" onClick={() => cancel(true)}>Cancel all</button>
      </p>
      {recent.length > 0 && (
        <div className="filter">
          <button className="small" style={{ marginLeft: 0, marginBottom: 6 }} onClick={() => setRecent([])}>Hide</button>
          {recent.map((j) => (
            <label key={j.id} style={{ cursor: "pointer" }} onClick={() => openJob(j.id)}>
              <b>{j.topic}</b>{" "}
              <span className="mute">
                {new Date(j.createdAt).toLocaleString()} · {j.searchCount} searches
                {j.archives && j.archives.length ? ` · ${j.archives.length} archive${j.archives.length > 1 ? "s" : ""}` : ""}
                {j.id === jobId ? " · showing below" : " · click to open"}
              </span>
            </label>
          ))}
        </div>
      )}

      {p && (
        <>
          <h2><span className="n">3</span>Wait: your searches are running</h2>
          <p style={{ margin: "0 0 4px" }}>
            <b>{p.done}</b> of {p.total} searches done
            {p.pending ? `, ${p.pending} waiting` : ""}
            {p.failed ? `, ${p.failed} failed` : ""}
            {p.cancelled ? `, ${p.cancelled} cancelled` : ""}.
          </p>
          <p className="mute" style={{ margin: 0 }}>You can close this page. PARES is often slow or down, so the helper keeps retrying by itself.</p>
          {status.tries > 0 && (
            <p className="mute">
              Tried {status.tries} time{status.tries === 1 ? "" : "s"} so far.
              {status.errs.length > 0 && <> Problems: {status.errs.map(([e, n]) => `${e} (${n} search${n === 1 ? "" : "es"})`).join("; ")}.</>}
              {status.next && <> Next try around {new Date(status.next).toLocaleTimeString()}.</>}
            </p>
          )}
        </>
      )}

      {records.length > 0 && <h2><span className="n">4</span>Results</h2>}
      {archives.length > 1 && (
        <div className="filter">
          <b>Show only these archives</b>
          {picked.length > 0 && <button className="small" onClick={() => setPicked([])}>Show all</button>}
          <div className="mute" style={{ marginBottom: 4 }}>Tick one or more to narrow the list. None ticked shows everything.</div>
          {archives.map(([name, n]) => (
            <label key={name}>
              <input type="checkbox" checked={picked.includes(name)} onChange={() => toggle(name)} />
              {name} ({n})
            </label>
          ))}
        </div>
      )}

      {records.length > 0 && <p className="mute">Showing {shown.length} of {records.length} records. Most likely matches first.</p>}
      {shown.map((r) => (
        <div className="card" key={r.id}>
          <a href={r.url} target="_blank" rel="noopener noreferrer">{r.title}</a>
          <div className="mute">{archiveOf(r)} · {r.dates} · {r.reference}</div>
          <div>{r.foundBy.map((t) => <span className="tag" key={t}>{t}</span>)}</div>
        </div>
      ))}
    </main>
  );
}
