import React, { useEffect, useRef, useState } from "react";

const css = `
body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#faf8f5;color:#241f1a}
main{max-width:760px;margin:0 auto;padding:20px 16px 60px}
h1{font:600 1.5rem Georgia,serif;margin:8px 0}
input,textarea{width:100%;font:inherit;padding:10px;border:1px solid #ddd3c6;border-radius:10px;box-sizing:border-box}
button{font:inherit;padding:12px;border-radius:10px;border:0;background:#8a2b2b;color:#fff;font-weight:600;width:100%;margin-top:12px}
.row{display:flex;gap:10px}.row>*{flex:1}
.card{background:#fff;border:1px solid #e4ddd3;border-radius:12px;padding:10px 14px;margin:8px 0}
.mute{color:#6b625a;font-size:.9rem}
.tag{display:inline-block;background:#f1ebe2;border-radius:999px;padding:1px 8px;font-size:.8rem;margin:2px 4px 0 0}
`;

async function api(path, secret, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { "content-type": "application/json", "x-app-secret": secret } });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
  return res.json();
}

export default function App() {
  const [secret, setSecret] = useState(() => localStorage.getItem("pares-secret") || "");
  const [topic, setTopic] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [jobId, setJobId] = useState(() => localStorage.getItem("pares-job") || "");
  const [data, setData] = useState(null);
  const [msg, setMsg] = useState("");
  const timer = useRef(null);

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

  async function submit() {
    setMsg("Planning searches…");
    localStorage.setItem("pares-secret", secret);
    try {
      const r = await api("/api/plan", secret, {
        method: "POST",
        body: JSON.stringify({ topic, fromYear: from, toYear: to }),
      });
      localStorage.setItem("pares-job", r.jobId);
      setJobId(r.jobId);
      setMsg(`Queued ${r.queued} searches. You can close this page; they run in the background.`);
    } catch (e) {
      setMsg(e.message);
    }
  }

  const p = data?.progress;
  return (
    <main>
      <style>{css}</style>
      <h1>PARES Helper</h1>
      <p className="mute">Describe a topic. Searches run slowly in the background, so you don't have to wait.</p>
      <input type="password" placeholder="Access secret" value={secret} onChange={(e) => setSecret(e.target.value)} />
      <textarea style={{ marginTop: 10 }} rows={3} placeholder="e.g. commerce involving cochineal (grana) in the 18th century" value={topic} onChange={(e) => setTopic(e.target.value)} />
      <div className="row" style={{ marginTop: 10 }}>
        <input inputMode="numeric" placeholder="From year" value={from} onChange={(e) => setFrom(e.target.value)} />
        <input inputMode="numeric" placeholder="To year" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <button onClick={submit}>Queue searches</button>
      <p className="mute">{msg}</p>

      {p && (
        <p>
          <b>{p.done}</b> of {p.total} searches done
          {p.pending ? `, ${p.pending} waiting` : ""}
          {p.failed ? `, ${p.failed} failed` : ""}.
        </p>
      )}
      {data?.records?.map((r) => (
        <div className="card" key={r.id}>
          <a href={r.url} target="_blank" rel="noopener noreferrer">{r.title}</a>
          <div className="mute">{r.archive} · {r.dates} · {r.reference}</div>
          <div>{r.foundBy.map((t) => <span className="tag" key={t}>{t}</span>)}</div>
        </div>
      ))}
    </main>
  );
}
