import { useEffect, useState } from "react";
import { api } from "./api";
import { Section } from "./ui";

export function Rules() {
  const [rules, setRules] = useState<{ section: string; rule: string }[]>([]);
  useEffect(() => {
    void api.rules().then(setRules);
  }, []);
  return (
    <Section title="Scoring rules applied by code">
      <p className="muted">
        These rules live in <code>src/config/rules.ts</code> and are applied by deterministic code in <code>src/scoring/</code>. The AI only extracts facts and quotes; it never sets ratings, points, gates or ranks.
      </p>
      <table className="simple">
        <tbody>
          {rules.map((r, i) => (
            <tr key={i}>
              <th>{r.section}</th>
              <td>{r.rule}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}
