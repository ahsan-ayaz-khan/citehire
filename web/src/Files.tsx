import { useRef, useState } from "react";
import { api, type State } from "./api";
import { Section } from "./ui";

export function Files({ state, onChange, onOpen }: { state: State; onChange: () => void; onOpen: (id: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const send = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.upload(files);
      setMsg(`Received ${files.length} file(s): ${r.added.length} new, ${r.duplicates.length} exact duplicate(s) skipped.`);
      onChange();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const p = state.progress;
  const readable = p.total - p.unreadable;
  const done = p.scored + p.failed;
  const nameOf = new Map(state.ranking.map((r) => [r.score.fileId, r.score.fileName]));

  return (
    <div className="stack">
      <div
        className={`dropzone ${drag ? "drag" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          void send([...e.dataTransfer.files]);
        }}
        onClick={() => input.current?.click()}
        role="button"
        tabIndex={0}
      >
        <input ref={input} type="file" multiple accept=".pdf,.docx,.txt" hidden onChange={(e) => void send([...(e.target.files ?? [])])} />
        <strong>{busy ? "Uploading…" : "Drop resumes here or click to choose"}</strong>
        <span>PDF, DOCX or TXT · select many at once · the same file is never processed twice</span>
      </div>
      {msg && <div className="banner">{msg}</div>}

      {p.total > 0 && (
        <Section
          title="Batch"
          aside={
            <button
              className="btn ghost danger"
              onClick={async () => {
                if (confirm("Remove all resumes, scores and corrections from this batch?")) {
                  await api.reset();
                  onChange();
                }
              }}
            >
              Clear batch
            </button>
          }
        >
          <div className="stats">
            <div>
              <b>{p.total}</b>
              <span>files received</span>
            </div>
            <div>
              <b>{p.scored}</b>
              <span>scored</span>
            </div>
            <div>
              <b>{p.queued + p.extracting}</b>
              <span>in progress</span>
            </div>
            <div className={p.unreadable + p.failed ? "warn" : ""}>
              <b>{p.unreadable + p.failed}</b>
              <span>not assessed</span>
            </div>
          </div>
          {p.busy && (
            <div className="progress" aria-label="Extraction progress">
              <div style={{ width: `${readable ? (done / readable) * 100 : 0}%` }} />
            </div>
          )}
        </Section>
      )}

      {(state.unreadable.length > 0 || state.failed.length > 0) && (
        <Section
          title="Not assessed (never scored as zero)"
          aside={
            state.failed.length > 0 && (
              <button className="btn ghost" onClick={async () => (await api.retryFailed(), onChange())}>
                Retry failed
              </button>
            )
          }
        >
          <table className="simple">
            <thead>
              <tr>
                <th>File</th>
                <th>Status</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {state.unreadable.map((u) => (
                <tr key={u.fileName}>
                  <td>{u.fileName}</td>
                  <td>
                    <span className="chip g-mis">Unreadable</span>
                  </td>
                  <td>{u.reason}</td>
                </tr>
              ))}
              {state.failed.map((u) => (
                <tr key={u.fileName}>
                  <td>{u.fileName}</td>
                  <td>
                    <span className="chip g-unv">Extraction failed</span>
                  </td>
                  <td>{u.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      {(state.duplicateUploads.length > 0 || state.possibleDuplicates.length > 0) && (
        <Section title="Duplicates">
          {state.duplicateUploads.length > 0 && (
            <>
              <h3>Same file uploaded again (skipped)</h3>
              <ul className="plain">
                {state.duplicateUploads.map((d, i) => (
                  <li key={i}>
                    <b>{d.fileName}</b> is identical to <b>{d.duplicateOf}</b>
                  </li>
                ))}
              </ul>
            </>
          )}
          {state.possibleDuplicates.length > 0 && (
            <>
              <h3>Possibly the same person in different files (kept, flagged for review)</h3>
              <ul className="plain">
                {state.possibleDuplicates.map((d, i) => (
                  <li key={i}>
                    {d.fileIds.map((id, j) => (
                      <span key={id}>
                        {j > 0 && " ↔ "}
                        <button className="link" onClick={() => onOpen(id)}>
                          {nameOf.get(id) ?? d.fileNames[j]}
                        </button>
                      </span>
                    ))}{" "}
                    <span className="muted">— matched on {d.matchedOn}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Section>
      )}

      {p.total === 0 && (
        <Section title="How CiteHire works">
          <ol className="how">
            <li>
              <b>Read.</b> Each file is split into numbered lines with their section headings. Files that can't be read are listed with the reason and never scored.
            </li>
            <li>
              <b>Extract.</b> The AI copies each job's employer, title, dates and the relevant duties word for word, with line numbers. It never gives ratings.
            </li>
            <li>
              <b>Verify.</b> Code looks up every quote in the resume. Anything the AI can't back with the resume's own words is thrown out.
            </li>
            <li>
              <b>Score.</b> Code calculates tenure, applies the Scoring Rules, checks both gates and ranks. The same resume always gets the same score.
            </li>
            <li>
              <b>Review.</b> People make the decision: unverified gates are flagged for review, and reviewer corrections are recorded in the audit log.
            </li>
          </ol>
        </Section>
      )}
    </div>
  );
}
