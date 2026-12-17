import Link from "next/link";

import { AskAgentButton } from "@/components/AskAgentButton";
import { StatTile } from "@/components/charts";
import { PlatformSection } from "@/components/PlatformFigures";
import { ProjectConsole } from "@/components/ProjectConsole";
import { ProjectStream } from "@/components/ProjectStream";
import { buildReport, compare, previousRange, projectRows, type Figure, type Report } from "@/lib/platformMetrics";
import { one, rangeFrom, type Params } from "@/lib/platformRange";
import { agentRunner } from "@/server/agent/agentRunner";
import { readConversation } from "@/server/agent/conversationLog";
import { editConversation } from "@/server/agent/conversations";
import { getDb } from "@/server/db/client";
import { loadPlatformData } from "@/server/platform/platformData";
import { PLATFORM_SPACE } from "@/server/workspace/projectNames";

export const dynamic = "force-dynamic";

const PRESETS = [{ days: 7, label: "7 days" }, { days: 28, label: "28 days" }, { days: 90, label: "90 days" }];

const figure = (r: Report, id: string): Figure | undefined => r.sections.flatMap((s) => s.figures).find((f) => f.id === id);

const PLATFORM_HINT = (
  <>
    Ask about any figure above, e.g. <em>“Why did more renders fail this month?”</em>, <em>“How can I use fewer tokens per
    video?”</em> or <em>“Which experiment should I run next for Shorts?”</em>
  </>
);

const PLATFORM_REPLIES = [
  { label: "Explain the weakest figure", text: "Look at platform_report for the last 28 days compared with the period before. Which figure got worse or is weakest, why (go to the records), and what would fix it?" },
  { label: "Use fewer tokens", text: "From platform_report, where does the agent spend the most tokens, and which concrete habit or toolkit change would cut it? Tie each to a figure." },
  { label: "Next experiment", text: "From platform_report's experiment ideas and channel_insights, which one experiment should I run next and why? Propose it with start_experiment." },
];

const PlatformPage = async ({ searchParams }: { searchParams: Promise<Params> }) => {
  const q = await searchParams;
  const data = await loadPlatformData(getDb());
  const firstDay = data.projects.filter((p) => p.kind === "project").map((p) => p.createdAt.slice(0, 10)).sort()[0] ?? null;
  const range = rangeFrom(q, firstDay);
  const comparing = one(q.compare) === "1";
  const report = buildReport(data, range);
  const changes = comparing ? compare(report, buildReport(data, previousRange(range))) : null;
  const rows = projectRows(data, range);
  const link = (extra: Record<string, string>) => `/platform?${new URLSearchParams({ ...(comparing ? { compare: "1" } : {}), ...extra })}`;
  const tile = (id: string, label: string) => {
    const f = figure(report, id);
    return <StatTile label={label} value={f?.display ?? "—"} note={f ? `${f.evidence}${f.n !== null ? `, n = ${f.n}` : ""}` : undefined} />;
  };

  return (
    <div className="project">
      <h1 className="page-title">Platform <span className="page-subtitle">how well the studio is working</span></h1>

      <form className="platform-controls" method="get" action="/platform">
        <div className="presets">
          {PRESETS.map((p) => (
            <Link key={p.days} href={link({ days: String(p.days) })}
              className={`preset ${!one(q.from) && one(q.all) !== "1" && (Number(one(q.days)) || 28) === p.days ? "preset-active" : ""}`}>{p.label}</Link>
          ))}
          {firstDay && <Link href={link({ all: "1" })} className={`preset ${one(q.all) === "1" ? "preset-active" : ""}`}>All time</Link>}
        </div>
        <label>From <input type="date" name="from" defaultValue={range.from} /></label>
        <label>To <input type="date" name="to" defaultValue={range.to} /></label>
        <label className="muted small"><span><input type="checkbox" name="compare" value="1" defaultChecked={comparing} /> Compare with the period before</span></label>
        <button type="submit" className="btn">Show</button>
      </form>
      <p className="muted small">
        {range.from} to {range.to}{comparing && ` · compared with ${previousRange(range).from} to ${previousRange(range).to}`}.
        Every figure is <span className="evidence evidence-measured">measured</span> (counted from a record), <span className="evidence evidence-calculated">calculated</span> (by
        the stated method) or <span className="evidence evidence-unavailable">unavailable</span> (no record, and why).
      </p>

      <div className="platform-tiles">
        {tile("videos_finished", "Videos finished")}
        {tile("published", "Published")}
        {tile("videos_relViews7", "Long videos: first week vs usual")}
        {tile("shorts_relViews7", "Shorts: first week vs usual")}
        {tile("render_success", "Renders that succeeded")}
        {tile("turns_per_video", "Agent turns per video")}
      </div>

      {report.sections.map((s) => <PlatformSection key={s.id} section={s} changes={changes} />)}

      <section className="card" id="improve">
        <h2>Ways to use fewer tokens</h2>
        {report.suggestions.length === 0
          ? <p className="muted">Nothing in this period's records points to a saving. Token records start on 8 Dec 2026; with more metered turns this gets sharper.</p>
          : <ul className="platform-list">{report.suggestions.map((s) => <li key={s.title}><strong>{s.title}.</strong> {s.why} <span className="muted small">{s.evidence}</span></li>)}</ul>}
      </section>

      <section className="card" id="experiments">
        <h2>Experiments</h2>
        {report.experiments.running.length > 0 && (
          <>
            <h3>Running</h3>
            <ul className="platform-list">
              {report.experiments.running.map((e) => (
                <li key={`${e.kind}-${e.trait}-${e.value}`}><strong>{e.trait.replace(/_/g, " ")}: {e.value}</strong> on {e.kind} · judged on {e.metric} · since {e.startedAt.slice(0, 10)}
                  <div className="muted small">{e.hypothesis}</div></li>
              ))}
            </ul>
          </>
        )}
        <h3>Worth testing</h3>
        {report.experiments.ideas.length === 0 ? <p className="muted">No idea stands out in this period's data.</p> : (
          <ul className="platform-list">
            {report.experiments.ideas.map((i) => (
              <li key={i.title}>
                <strong>{i.title}</strong> <span className={`badge confidence-${i.confidence}`}>{i.confidence}</span>
                <div className="small">{i.why}</div>
                <AskAgentButton project={PLATFORM_SPACE} label="Plan this experiment"
                  message={`Plan an experiment for: ${i.title} (${i.kind}, judged on ${i.metric}). Why: ${i.why} Check it against channel_insights first; if it holds up, propose it with start_experiment.`} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card" id="projects">
        <h2>Projects in this period</h2>
        {rows.length === 0 ? <p className="muted">No project was active in this period.</p> : (
          <table className="figure-table">
            <thead><tr><th>Project</th><th>Started</th><th>Finished</th><th>Turns</th><th>Renders (failed)</th><th>Cache</th><th>Open FIX</th><th>Uploaded</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name}>
                  <td><Link href={`/platform/${encodeURIComponent(r.name)}`}>{r.name}</Link></td>
                  <td className="value muted">{r.createdAt.slice(0, 10)}</td>
                  <td>{r.finished ? "yes" : "—"}</td>
                  <td className="value">{r.turns}</td>
                  <td className="value">{r.renders}{r.failedRenders ? ` (${r.failedRenders})` : ""}</td>
                  <td className="value">{r.cacheHit === null ? "—" : `${Math.round(r.cacheHit * 100)}%`}</td>
                  <td className="value">{r.openFixes || "—"}</td>
                  <td>{r.uploaded ? "yes" : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section id="ask">
        <h2>Ask the agent</h2>
        <ProjectStream project={PLATFORM_SPACE}>
          <ProjectConsole initialEvents={readConversation(editConversation(PLATFORM_SPACE))} initialBusy={agentRunner().isBusy(editConversation(PLATFORM_SPACE))}
            emptyHint={PLATFORM_HINT} quickReplies={PLATFORM_REPLIES} />
        </ProjectStream>
      </section>
    </div>
  );
};

export default PlatformPage;
