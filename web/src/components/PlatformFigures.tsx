/** A section of the platform dashboard: each figure with its evidence, sample size, method and period change. */
import type { Change, Section } from "@/lib/platformMetrics";

const CHANGE_MARK = { better: "▲", worse: "▼", same: "≈" } as const;

export const PlatformSection = ({ section, changes }: { section: Section; changes: Map<string, Change> | null }) => (
  <section className="card" id={section.id}>
    <h2>{section.title}</h2>
    <p>{section.headline}</p>
    <table className="figure-table">
      <thead>
        <tr><th>Figure</th><th>Value</th>{changes && <th>vs previous period</th>}<th>Evidence</th><th>n</th><th>How</th></tr>
      </thead>
      <tbody>
        {section.figures.map((f) => {
          const c = changes?.get(f.id);
          return (
            <tr key={f.id}>
              <td>{f.label}{f.note && <div className="muted small">{f.note}</div>}</td>
              <td className="value">{f.display}</td>
              {changes && (
                <td>{c ? <span className={`change change-${c.verdict}`} title={`before: ${c.beforeDisplay}`}>{CHANGE_MARK[c.verdict]} {c.verdict} <span className="muted">(was {c.beforeDisplay})</span></span>
                  : <span className="muted small">—</span>}</td>
              )}
              <td><span className={`evidence evidence-${f.evidence}`}>{f.evidence}</span></td>
              <td className="value muted">{f.n ?? "—"}</td>
              <td><details><summary>method</summary><div className="small">{f.method}</div><div className="muted small">Source: {f.source}</div></details></td>
            </tr>
          );
        })}
      </tbody>
    </table>
    {section.notes && section.notes.length > 0 && (
      <ul className="muted small">{section.notes.map((n) => <li key={n}>{n}</li>)}</ul>
    )}
  </section>
);
