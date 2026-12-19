import { api, type State } from "./api";
import { Empty, Section } from "./ui";

const LABEL: Record<string, string> = {
  materialsInvoicing: "Materials invoicing",
  arFollowThrough: "AR follow-through",
  payroll: "Payroll",
  vendorAp: "Vendor AP",
  accountingDegree: "Accounting degree gate",
  advancedExcel: "Advanced Excel gate",
};

export function AuditLog({ state, onChange }: { state: State; onChange: () => void }) {
  const names = new Map(state.ranking.map((r) => [r.score.fileId, r.score.fileName]));
  if (!state.corrections.length) return <Empty>No reviewer corrections yet. Open a candidate and use “Correct this rating…”.</Empty>;
  return (
    <Section title="Reviewer corrections">
      <table className="simple">
        <thead>
          <tr>
            <th>When</th>
            <th>Reviewer</th>
            <th>File</th>
            <th>Item</th>
            <th>Change</th>
            <th>Reason</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {[...state.corrections].reverse().map((c) => (
            <tr key={c.id}>
              <td>{new Date(c.at).toLocaleString()}</td>
              <td>{c.reviewer}</td>
              <td>{names.get(c.fileId) ?? c.fileId.slice(0, 8)}</td>
              <td>{LABEL[c.target] ?? c.target}</td>
              <td>
                {c.from} → <b>{c.to}</b>
              </td>
              <td>{c.reason}</td>
              <td>
                <button className="link small" onClick={async () => (await api.undoCorrection(c.id), onChange())}>
                  Undo
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}
