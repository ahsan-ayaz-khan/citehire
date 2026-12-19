import { useEffect, useMemo, useRef, useState } from "react";
import type { CandidateScore, Citation, CorrectionTarget, CriterionResult, GateResult } from "../../src/domain/types";
import { displayName } from "./App";
import { api, pts, type CandidateDetail } from "./api";
import { AnswerView } from "./Ask";
import { CitationView, GateChip, RatingChip } from "./ui";

const CRITERIA: { key: "materialsInvoicing" | "arFollowThrough" | "payroll"; label: string; max: string }[] = [
  { key: "materialsInvoicing", label: "Customer materials invoicing", max: "65" },
  { key: "arFollowThrough", label: "AR follow-through", max: "10" },
  { key: "payroll", label: "Payroll", max: "25" },
];

export function CandidatePanel({ fileId, blind, onClose, onChanged }: { fileId: string; blind: boolean; onClose: () => void; onChanged: () => void }) {
  const [data, setData] = useState<CandidateDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<Set<string>>(new Set());
  const [view, setView] = useState<"evidence" | "resume" | "ask">("evidence");

  const load = async () => {
    try {
      setData(await api.candidate(fileId));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  useEffect(() => {
    void load();
  }, [fileId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const openCitation = (c: Citation) => {
    setHighlight(new Set(c.lineIds));
    setView("resume");
  };

  const s = data?.score;
  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()} aria-label="Candidate detail">
        <header className="drawer-head">
          <div>
            <h2>{s ? displayName(s.displayName, s.fileId, blind) : data?.fileName ?? "Loading…"}</h2>
            {!blind && data && <div className="file">{data.fileName}</div>}
          </div>
          {s && (
            <div className="drawer-total">
              <b>{pts(s.totalCents)}</b>
              <span>of 100.00</span>
            </div>
          )}
          <button className="btn ghost" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <nav className="tabs small">
          {(["evidence", "resume", "ask"] as const).map((v) => (
            <button key={v} className={view === v ? "active" : ""} onClick={() => setView(v)}>
              {v === "evidence" ? "Score & evidence" : v === "resume" ? "Resume text" : "Ask about this resume"}
            </button>
          ))}
        </nav>
        <div className="drawer-body">
          {error && <div className="banner error">{error}</div>}
          {data && !s && view === "evidence" && <div className="banner">This resume has not been scored yet (still processing or extraction failed).</div>}
          {data && s && view === "evidence" && <Evidence s={s} onOpen={openCitation} onChanged={() => (void load(), onChanged())} />}
          {data && view === "resume" && <ResumeText data={data} highlight={highlight} blind={blind} name={s?.displayName} />}
          {data && view === "ask" && <AskOne fileId={fileId} onOpen={openCitation} />}
        </div>
      </aside>
    </div>
  );
}

function Evidence({ s, onOpen, onChanged }: { s: CandidateScore; onOpen: (c: Citation) => void; onChanged: () => void }) {
  return (
    <div className="stack">
      {(s.safetyFlags.length > 0 || s.reviewNotes.length > 0) && (
        <div className="notes">
          {s.safetyFlags.map((f, i) => (
            <div key={i} className="banner warn">
              <b>Instruction-like text ignored</b> ({f.source === "pattern" ? "detected by code" : "reported by AI"}, {f.lineIds.join(", ")}): “{f.excerpt}”
            </div>
          ))}
          {s.reviewNotes.map((n, i) => (
            <div key={i} className="banner">
              {n}
            </div>
          ))}
        </div>
      )}

      <div className="score-grid">
        {CRITERIA.map(({ key, label, max }) => (
          <CriterionCard key={key} s={s} target={key} label={label} max={max} r={s.criteria[key]} onOpen={onOpen} onChanged={onChanged} />
        ))}
        <div className="score-sum">
          <div>
            AR score <b>{pts(s.arCents)}</b> / 75
          </div>
          <div>
            Total <b>{pts(s.totalCents)}</b> / 100
          </div>
        </div>
        <CriterionCard s={s} target="vendorAp" label="Vendor AP (displayed, 0 points)" max="0" r={s.vendorAp} onOpen={onOpen} onChanged={onChanged} />
      </div>

      <h3>Gates (decide the ranking group, never the points)</h3>
      <div className="score-grid">
        <GateCard s={s} target="accountingDegree" label="Accounting degree" g={s.gates.accountingDegree} onOpen={onOpen} onChanged={onChanged} />
        <GateCard s={s} target="advancedExcel" label="Advanced Excel" g={s.gates.advancedExcel} onOpen={onOpen} onChanged={onChanged} />
      </div>

      <h3>Jobs and calculated tenure</h3>
      <table className="simple">
        <thead>
          <tr>
            <th>Title · Employer (as written)</th>
            <th>Resume dates</th>
            <th>Calculated</th>
            <th>Counts?</th>
          </tr>
        </thead>
        <tbody>
          {s.jobs.map((j) => (
            <tr key={j.index}>
              <td>
                <b>{j.title}</b>
                <div className="muted">{j.employer}</div>
              </td>
              <td>
                {j.tenure.startText || "—"} – {j.tenure.endText || "—"}
              </td>
              <td title={j.tenure.note}>{j.tenure.months != null ? `${j.tenure.months} mo` : j.tenure.minMonths != null ? `${j.tenure.minMonths}–${j.tenure.maxMonths} mo` : "unknown"}</td>
              <td>
                <span className={`chip ${j.tenure.status === "qualifies" ? "g-met" : j.tenure.status === "uncertain" ? "g-unv" : "g-mis"}`}>{j.tenure.status}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {s.verificationIssues.length > 0 && (
        <details>
          <summary>{s.verificationIssues.length} AI-extracted item(s) failed citation checks and were not used</summary>
          <ul className="plain small">
            {s.verificationIssues.map((v, i) => (
              <li key={i}>
                <b>{v.what}</b>: “{v.quote}” — {v.problem}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function CriterionCard({ s, target, label, max, r, onOpen, onChanged }: { s: CandidateScore; target: CorrectionTarget; label: string; max: string; r: CriterionResult; onOpen: (c: Citation) => void; onChanged: () => void }) {
  const counted = r.evidence.filter((e) => e.rating !== "No" || r.rating === "No");
  return (
    <div className="card">
      <div className="card-head">
        <h4>{label}</h4>
        <RatingChip rating={r.rating} cents={target === "vendorAp" ? undefined : r.cents} corrected={!!r.corrected} />
        {max !== "0" && <span className="muted small">max {max}</span>}
      </div>
      <p>{r.explanation}</p>
      {r.corrected && (
        <div className="banner small">
          ✎ Changed from <b>{r.corrected.from}</b> to <b>{r.corrected.to}</b> by {r.corrected.reviewer}: {r.corrected.reason}
        </div>
      )}
      {counted.length > 0 && (
        <details open={r.rating !== "No"}>
          <summary>Evidence ({counted.length})</summary>
          {counted.map((e, i) => {
            const job = s.jobs.find((j) => j.evidence.includes(e));
            return (
              <div key={i} className="evidence">
                <div className="evidence-meta">
                  <RatingChip rating={e.rating} /> {job && <span className="muted">{job.title} · {job.tenure.months ?? "?"} mo{job.eligible ? "" : ` · ${job.tenure.status}`}</span>}
                </div>
                <div className="small">
                  {e.reason}
                  {e.missingFact && <em> Missing: {e.missingFact}.</em>}
                </div>
                <CitationView c={e.citation} onOpen={onOpen} />
              </div>
            );
          })}
        </details>
      )}
      {r.excluded.length > 0 && (
        <details>
          <summary>Did not count ({r.excluded.length})</summary>
          {r.excluded.map((x, i) => (
            <div key={i} className="evidence">
              <div className="small muted">{x.reason}</div>
              <CitationView c={x.item.citation} onOpen={onOpen} />
            </div>
          ))}
        </details>
      )}
      <CorrectionForm fileId={s.fileId} target={target} current={r.rating} options={["Yes", "Maybe", "No"]} onChanged={onChanged} />
    </div>
  );
}

function GateCard({ s, target, label, g, onOpen, onChanged }: { s: CandidateScore; target: CorrectionTarget; label: string; g: GateResult; onOpen: (c: Citation) => void; onChanged: () => void }) {
  return (
    <div className="card">
      <div className="card-head">
        <h4>{label}</h4>
        <GateChip status={g.status} corrected={!!g.corrected} />
      </div>
      <p>{g.explanation}</p>
      {g.status === "Unverified" && <p className="small muted">Unverified prompts human review. It is never an automatic rejection.</p>}
      {g.corrected && (
        <div className="banner small">
          ✎ Changed from <b>{g.corrected.from}</b> to <b>{g.corrected.to}</b> by {g.corrected.reviewer}: {g.corrected.reason}
        </div>
      )}
      {g.citations.map((c, i) => (
        <CitationView key={i} c={c} onOpen={onOpen} />
      ))}
      <CorrectionForm fileId={s.fileId} target={target} current={g.status} options={["Met", "Unverified", "Documented mismatch"]} onChanged={onChanged} />
    </div>
  );
}

function CorrectionForm({ fileId, target, current, options, onChanged }: { fileId: string; target: CorrectionTarget; current: string; options: string[]; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState(current);
  const [reason, setReason] = useState("");
  const [reviewer, setReviewer] = useState(() => {
    try {
      return localStorage.getItem("citehire.reviewer") ?? "";
    } catch {
      return "";
    }
  });
  const [err, setErr] = useState<string | null>(null);

  if (!open)
    return (
      <button className="link small" onClick={() => setOpen(true)}>
        Correct this rating…
      </button>
    );
  return (
    <form
      className="correction"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          try {
            localStorage.setItem("citehire.reviewer", reviewer);
          } catch {
            /* storage unavailable */
          }
          await api.correct({ fileId, target, to, reason, reviewer: reviewer || "Reviewer" });
          setOpen(false);
          setReason("");
          onChanged();
        } catch (x) {
          setErr((x as Error).message);
        }
      }}
    >
      <select value={to} onChange={(e) => setTo(e.target.value)}>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
      <input placeholder="Reason (required, kept in the audit log)" value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} />
      <input placeholder="Your name" value={reviewer} onChange={(e) => setReviewer(e.target.value)} />
      <button className="btn" type="submit" disabled={to === current}>
        Save
      </button>
      <button className="btn ghost" type="button" onClick={() => setOpen(false)}>
        Cancel
      </button>
      {err && <div className="error small">{err}</div>}
    </form>
  );
}

function ResumeText({ data, highlight, blind, name }: { data: CandidateDetail; highlight: Set<string>; blind: boolean; name?: string }) {
  const first = useRef<HTMLDivElement>(null);
  useEffect(() => {
    first.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [highlight]);
  const firstId = useMemo(() => data.lines.find((l) => highlight.has(l.id))?.id, [data, highlight]);
  const firstSection = data.lines.findIndex((l) => l.section !== data.lines[0]?.section);

  let prevSection = "";
  return (
    <div className="resume">
      {data.lines.map((l, i) => {
        const showSection = l.section !== prevSection;
        prevSection = l.section;
        // Blind review hides the name/contact block and the name wherever it appears.
        let text = l.text;
        if (blind && (i < (firstSection < 0 ? 4 : Math.min(firstSection, 6)) || (name && text.includes(name)))) text = "▇▇▇▇▇▇ (hidden in blind review)";
        return (
          <div key={l.id}>
            {showSection && <div className="resume-section">{l.section}</div>}
            <div ref={l.id === firstId ? first : undefined} className={`resume-line ${highlight.has(l.id) ? "hl" : ""}`}>
              <span className="lid">{l.id}</span>
              <span>{text}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function AskOne({ fileId, onOpen }: { fileId: string; onOpen: (c: Citation) => void }) {
  const [q, setQ] = useState("What did this candidate do in their current or most recent job, and when?");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Awaited<ReturnType<typeof api.ask>> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="stack">
      <form
        className="ask-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr(null);
          try {
            setAnswer(await api.ask(q, fileId));
          } catch (x) {
            setErr((x as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <textarea value={q} onChange={(e) => setQ(e.target.value)} rows={2} />
        <button className="btn" disabled={busy}>
          {busy ? "Reading resume…" : "Ask"}
        </button>
      </form>
      {err && <div className="banner error">{err}</div>}
      {answer && <AnswerView a={answer} onOpen={onOpen} />}
    </div>
  );
}
