import { useState } from "react";
import type { Citation } from "../../src/domain/types";
import type { BatchRow, VerifiedClaim } from "../../src/qa/qa";
import { displayName } from "./App";
import { api, type AskResponse, type BatchResult, type State } from "./api";
import { CitationView, Section, StatusChip } from "./ui";

const EXAMPLES_BATCH = [
  "Who has at least 12 months issuing customer invoices for physical products?",
  "Which candidates have processed payroll including overtime and deductions?",
  "Who has used Power Query or built PivotTables with VLOOKUP/XLOOKUP?",
  "Which candidates have worked at a metals, steel or building-materials company?",
];

export function Ask({ state, blind, onOpen }: { state: State; blind: boolean; onOpen: (id: string) => void }) {
  const [q, setQ] = useState(EXAMPLES_BATCH[0]!);
  const [scope, setScope] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [answer, setAnswer] = useState<AskResponse | BatchResult | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const candidates = [...state.ranking].sort((a, b) => a.score.displayName.localeCompare(b.score.displayName));

  const run = async () => {
    setBusy(true);
    setErr(null);
    setAnswer(null);
    setProgress(null);
    try {
      const r = await api.ask(q, scope || undefined);
      if (r.kind !== "job") {
        setAnswer(r);
        return;
      }
      setProgress({ done: 0, total: r.total });
      for (;;) {
        await new Promise((res) => setTimeout(res, 1500));
        const j = await api.job(r.jobId);
        setProgress({ done: j.done, total: j.total });
        if (j.status === "done" && j.result) {
          setAnswer(j.result);
          break;
        }
        if (j.status === "error") throw new Error(j.error ?? "Batch question failed");
      }
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <Section title="Ask about the resumes">
        <form
          className="ask-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run();
          }}
        >
          <select value={scope} onChange={(e) => setScope(e.target.value)} aria-label="Scope">
            <option value="">All resumes in the batch ({state.progress.total - state.progress.unreadable} readable)</option>
            {candidates.map((r) => (
              <option key={r.score.fileId} value={r.score.fileId}>
                One resume: {displayName(r.score.displayName, r.score.fileId, blind)}
              </option>
            ))}
          </select>
          <textarea value={q} onChange={(e) => setQ(e.target.value)} rows={2} />
          <button className="btn" disabled={busy || !q.trim()}>
            {busy ? "Working…" : "Ask"}
          </button>
        </form>
        <div className="examples">
          {(scope ? ["What did this candidate do in their current or most recent job, and when?", "Has this candidate applied customer payments or handled collections?", "What degree does this candidate hold, exactly as written?"] : EXAMPLES_BATCH).map((x) => (
            <button key={x} className="pill" onClick={() => setQ(x)} type="button">
              {x}
            </button>
          ))}
        </div>
        {progress && busy && (
          <div>
            <div className="muted small">
              Checking every resume: {progress.done} / {progress.total}
            </div>
            <div className="progress">
              <div style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
            </div>
          </div>
        )}
      </Section>
      {err && <div className="banner error">{err}</div>}
      {answer && <AnswerView a={answer} blind={blind} onOpenCandidate={onOpen} />}
    </div>
  );
}

export function AnswerView({ a, blind = false, onOpen, onOpenCandidate }: { a: AskResponse | BatchResult; blind?: boolean; onOpen?: (c: Citation) => void; onOpenCandidate?: (id: string) => void }) {
  if (a.kind === "refused") return <div className="banner warn">{a.reason}</div>;
  if (a.kind === "job") return null;
  if (a.kind === "single") {
    return (
      <Section title="Answer" aside={<span className="muted small">{a.fileName}</span>}>
        <p className="summary">{a.summary}</p>
        <Claims claims={a.claims} onOpen={onOpen} />
        <p className="muted small">Each claim's quote was checked against the resume by code. Claims whose quote could not be found are shown as Uncertain.</p>
      </Section>
    );
  }
  return <BatchView r={a} blind={blind} onOpenCandidate={onOpenCandidate} />;
}

function Claims({ claims, onOpen }: { claims: VerifiedClaim[]; onOpen?: (c: Citation) => void }) {
  return (
    <ul className="claims">
      {claims.map((c, i) => (
        <li key={i}>
          <div className="claim-head">
            <StatusChip status={c.status} />
            <span>{c.statement}</span>
          </div>
          {c.note && <div className="small muted">{c.note}</div>}
          {c.citations.map((cit, j) => (
            <CitationView key={j} c={cit} onOpen={onOpen} />
          ))}
        </li>
      ))}
    </ul>
  );
}

function BatchView({ r, blind, onOpenCandidate }: { r: BatchResult; blind: boolean; onOpenCandidate?: (id: string) => void }) {
  const row = (x: BatchRow) => (
    <div key={x.fileId} className="batch-row">
      <button className="link cand" onClick={() => onOpenCandidate?.(x.fileId)}>
        {displayName(x.displayName, x.fileId, blind)}
      </button>
      <Claims claims={x.claims.filter((c) => c.status !== "Not found in reviewed documents" || x.verdict !== "matches")} />
    </div>
  );
  return (
    <div className="stack">
      <div className="banner ok">
        <b>Checked every resume.</b> Reviewed <b>{r.reviewed}</b> of {r.totalFiles} files · could not be assessed: <b>{r.notAssessed.length}</b> · matches: <b>{r.matches.length}</b> · uncertain: <b>{r.uncertain.length}</b> · no match: <b>{r.doesNotMatch.length}</b>
      </div>
      <Section title={`Matches (${r.matches.length})`}>{r.matches.length ? r.matches.map(row) : <p className="muted">No resume clearly satisfies this question.</p>}</Section>
      {r.uncertain.length > 0 && <Section title={`Uncertain (${r.uncertain.length}) — needs a human look`}>{r.uncertain.map(row)}</Section>}
      <details className="panel">
        <summary>No match ({r.doesNotMatch.length})</summary>
        <ul className="plain columns">
          {r.doesNotMatch.map((x) => (
            <li key={x.fileId}>
              <button className="link" onClick={() => onOpenCandidate?.(x.fileId)}>
                {displayName(x.displayName, x.fileId, blind)}
              </button>
            </li>
          ))}
        </ul>
      </details>
      {r.notAssessed.length > 0 && (
        <Section title={`Could not be assessed (${r.notAssessed.length})`}>
          <ul className="plain">
            {r.notAssessed.map((n) => (
              <li key={n.fileName}>
                <b>{n.fileName}</b>: {n.reason}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
