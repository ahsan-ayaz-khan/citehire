import type { ReactNode } from "react";
import type { Citation, ClaimStatus, GateStatus, Rating } from "../../src/domain/types";

export function RatingChip({ rating, cents, corrected }: { rating: Rating; cents?: number; corrected?: boolean }) {
  return (
    <span className={`chip r-${rating.toLowerCase()}`} title={corrected ? "Changed by a reviewer" : undefined}>
      {rating}
      {cents !== undefined && <span className="chip-pts">{(cents / 100).toFixed(2)}</span>}
      {corrected && <span className="chip-flag">✎</span>}
    </span>
  );
}

const GATE_CLASS: Record<GateStatus, string> = { Met: "g-met", Unverified: "g-unv", "Documented mismatch": "g-mis" };
export function GateChip({ status, corrected }: { status: GateStatus; corrected?: boolean }) {
  return (
    <span className={`chip ${GATE_CLASS[status]}`}>
      {status === "Documented mismatch" ? "Mismatch" : status}
      {corrected && <span className="chip-flag">✎</span>}
    </span>
  );
}

const STATUS_CLASS: Record<ClaimStatus, string> = { Documented: "s-doc", Uncertain: "s-unc", "Not found in reviewed documents": "s-nf" };
export function StatusChip({ status }: { status: ClaimStatus }) {
  return <span className={`chip ${STATUS_CLASS[status]}`}>{status}</span>;
}

export function CitationView({ c, onOpen }: { c: Citation; onOpen?: (c: Citation) => void }) {
  return (
    <div className="cite">
      <blockquote>“{c.excerpt}”</blockquote>
      <button type="button" className="cite-ref" onClick={onOpen ? () => onOpen(c) : undefined} disabled={!onOpen} title="Show in resume">
        {c.fileName} › {c.section} › {c.lineIds.length > 1 ? `${c.lineIds[0]}–${c.lineIds[c.lineIds.length - 1]}` : c.lineIds[0]}
        {c.page > 1 ? ` · p.${c.page}` : ""}
      </button>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function Section({ title, aside, children }: { title: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel">
      <header className="panel-head">
        <h2>{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}
