import { useMemo, useState } from "react";
import type { RankedRow } from "../../src/domain/types";
import { displayName } from "./App";
import { pts, type State } from "./api";
import { Empty, GateChip, RatingChip } from "./ui";

export function Ranking({ state, blind, onOpen }: { state: State; blind: boolean; onOpen: (id: string) => void }) {
  const [filter, setFilter] = useState("");
  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? state.ranking.filter((r) => `${r.score.displayName} ${r.score.fileName}`.toLowerCase().includes(q)) : state.ranking;
  }, [state.ranking, filter]);

  if (!state.ranking.length) return <Empty>No scored candidates yet. Upload resumes on the first tab.</Empty>;

  const groups: [string, RankedRow[]][] = [
    ["Both gates met", rows.filter((r) => r.group === "Both gates met")],
    ["Other candidates", rows.filter((r) => r.group === "Other candidates")],
  ];
  const notAssessed = state.unreadable.length + state.failed.length;

  return (
    <div className="stack">
      <div className="toolbar">
        <input className="search" placeholder="Filter by name or file…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <span className="muted">
          {state.ranking.length} ranked{notAssessed ? ` · ${notAssessed} not assessed (listed on the Upload tab, not ranked)` : ""}
          {state.progress.busy ? " · still reading resumes…" : ""}
        </span>
      </div>
      <div className="table-wrap">
        <table className="ranking">
          <thead>
            <tr>
              <th>Rank</th>
              <th>Candidate</th>
              <th title="65 points">
                Materials
                <br />
                invoicing
              </th>
              <th title="10 points">
                AR follow-
                <br />
                through
              </th>
              <th title="Materials invoicing + AR follow-through, of 75">AR score</th>
              <th title="25 points">Payroll</th>
              <th title="Displayed only, 0 points">
                Vendor AP
                <br />
                <small>0 pts</small>
              </th>
              <th>
                Accounting
                <br />
                degree
              </th>
              <th>
                Advanced
                <br />
                Excel
              </th>
              <th className="num">Total</th>
              <th />
            </tr>
          </thead>
          {groups.map(([label, list]) =>
            list.length ? (
              <tbody key={label}>
                <tr className="group-row">
                  <td colSpan={11}>
                    {label} <span className="muted">({list.length})</span>
                  </td>
                </tr>
                {list.map((r) => {
                  const s = r.score;
                  const c = s.criteria;
                  return (
                    <tr key={s.fileId} className="clickable" onClick={() => onOpen(s.fileId)}>
                      <td className="rank">{r.rank}</td>
                      <td>
                        <div className="cand">{displayName(s.displayName, s.fileId, blind)}</div>
                        {!blind && <div className="file">{s.fileName}</div>}
                      </td>
                      <td>
                        <RatingChip rating={c.materialsInvoicing.rating} cents={c.materialsInvoicing.cents} corrected={!!c.materialsInvoicing.corrected} />
                      </td>
                      <td>
                        <RatingChip rating={c.arFollowThrough.rating} cents={c.arFollowThrough.cents} corrected={!!c.arFollowThrough.corrected} />
                      </td>
                      <td className="num">{pts(s.arCents)}</td>
                      <td>
                        <RatingChip rating={c.payroll.rating} cents={c.payroll.cents} corrected={!!c.payroll.corrected} />
                      </td>
                      <td>
                        <RatingChip rating={s.vendorAp.rating} corrected={!!s.vendorAp.corrected} />
                      </td>
                      <td>
                        <GateChip status={s.gates.accountingDegree.status} corrected={!!s.gates.accountingDegree.corrected} />
                      </td>
                      <td>
                        <GateChip status={s.gates.advancedExcel.status} corrected={!!s.gates.advancedExcel.corrected} />
                      </td>
                      <td className="num total">{pts(s.totalCents)}</td>
                      <td className="flags">
                        {s.safetyFlags.length > 0 && <span title="Contains instruction-like text (ignored)">⚠</span>}
                        {s.verificationIssues.length > 0 && <span title={`${s.verificationIssues.length} AI item(s) failed citation checks and were not used`}>⊘</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            ) : null,
          )}
        </table>
      </div>
      <p className="muted small">
        Ranks: both-gates-met group first, then by total. Same group and same total share a rank (listed by last name) and the next rank skips (1, 2, 3, 3, 5). ⚠ = instruction-like text found and ignored. ⊘ = some AI output failed citation checks and was discarded. ✎ = changed by a reviewer.
      </p>
    </div>
  );
}
