import { useCallback, useEffect, useState } from "react";
import { api, type State } from "./api";
import { Ask } from "./Ask";
import { CandidatePanel } from "./Candidate";
import { Files } from "./Files";
import { Ranking } from "./Ranking";
import { Rules } from "./Rules";
import { AuditLog } from "./AuditLog";

type Tab = "files" | "ranking" | "ask" | "rules" | "audit";

export function App() {
  const [state, setState] = useState<State | null>(null);
  const [tab, setTab] = useState<Tab>("files");
  const [openId, setOpenId] = useState<string | null>(null);
  const [blind, setBlind] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setState(await api.state());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Poll while extraction is running.
  useEffect(() => {
    if (!state?.progress.busy) return;
    const t = setInterval(refresh, 2000);
    return () => clearInterval(t);
  }, [state?.progress.busy, refresh]);

  const scored = state?.ranking.length ?? 0;
  const notAssessed = (state?.unreadable.length ?? 0) + (state?.failed.length ?? 0);

  const tabs: [Tab, string][] = [
    ["files", "Upload & files"],
    ["ranking", `Ranking${scored ? ` (${scored})` : ""}`],
    ["ask", "Ask"],
    ["rules", "Scoring rules"],
    ["audit", `Audit log${state?.corrections.length ? ` (${state.corrections.length})` : ""}`],
  ];

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo" aria-hidden>
            ✓
          </span>
          <div>
            <h1>CiteHire</h1>
            <p>AI extracts · code scores · humans decide</p>
          </div>
        </div>
        <div className="role">Excel &amp; Cost Accountant · evaluation date Dec 16, 2026</div>
        <div className="top-actions">
          <label className="toggle" title="Hide candidate names to reduce bias while reviewing">
            <input type="checkbox" checked={blind} onChange={(e) => setBlind(e.target.checked)} /> Blind review
          </label>
          <a className={`btn ${scored ? "" : "disabled"}`} href={scored ? "/api/export.xlsx" : undefined}>
            Export Excel
          </a>
        </div>
      </header>

      <nav className="tabs" role="tablist">
        {tabs.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
        {state && state.progress.total > 0 && (
          <span className="tab-status">
            {state.progress.busy ? `Reading resumes… ${state.progress.scored + state.progress.failed}/${state.progress.total - state.progress.unreadable}` : `${scored} scored`}
            {notAssessed > 0 && ` · ${notAssessed} not assessed`}
          </span>
        )}
      </nav>

      {error && <div className="banner error">{error}</div>}

      <main>
        {!state ? (
          <div className="empty">Loading…</div>
        ) : tab === "files" ? (
          <Files state={state} onChange={refresh} onOpen={setOpenId} />
        ) : tab === "ranking" ? (
          <Ranking state={state} blind={blind} onOpen={setOpenId} />
        ) : tab === "ask" ? (
          <Ask state={state} blind={blind} onOpen={setOpenId} />
        ) : tab === "rules" ? (
          <Rules />
        ) : (
          <AuditLog state={state} onChange={refresh} />
        )}
      </main>

      {openId && <CandidatePanel fileId={openId} blind={blind} onClose={() => setOpenId(null)} onChanged={refresh} />}
    </div>
  );
}

export function displayName(name: string, fileId: string, blind: boolean): string {
  return blind ? `Candidate ${fileId.slice(0, 6).toUpperCase()}` : name;
}
