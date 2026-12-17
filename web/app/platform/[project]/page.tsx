import Link from "next/link";
import { notFound } from "next/navigation";

import { AskAgentButton } from "@/components/AskAgentButton";
import { PlatformSection } from "@/components/PlatformFigures";
import { buildReport, compare, fixOutcomes, forProject, inRange, previousRange } from "@/lib/platformMetrics";
import { one, rangeFrom, type Params } from "@/lib/platformRange";
import { getDb } from "@/server/db/client";
import { loadPlatformData } from "@/server/platform/platformData";
import { PLATFORM_SPACE } from "@/server/workspace/projectNames";

export const dynamic = "force-dynamic";

const when = (iso: string) => iso.replace("T", " ").slice(0, 16);
const secs = (s: number | null) => (s === null ? "—" : s < 120 ? `${Math.round(s)} s` : `${(s / 60).toFixed(1)} min`);

/** One project's part in the platform figures: its renders, checks and agent turns, over the chosen period. */
const ProjectPlatformPage = async ({ params, searchParams }: { params: Promise<{ project: string }>; searchParams: Promise<Params> }) => {
  const name = decodeURIComponent((await params).project);
  const q = await searchParams;
  const all = await loadPlatformData(getDb());
  const data = forProject(all, name);
  if (!data.projects.length) notFound();
  const created = data.projects[0].createdAt.slice(0, 10);
  // a project is reviewed over its whole life unless a period is asked for
  const range = rangeFrom({ all: "1", ...q }, created);
  const comparing = one(q.compare) === "1";
  const report = buildReport(data, range);
  const changes = comparing ? compare(report, buildReport(data, previousRange(range))) : null;
  const runs = data.runs.filter((r) => inRange(r.startedAt, range));
  const renders = runs.filter((r) => r.command === "render").reverse();
  const outcomes = fixOutcomes(runs.flatMap((r) => r.checks));
  const turns = data.turns.filter((t) => inRange(t.startedAt, range));

  return (
    <div className="project">
      <h1 className="page-title"><Link href="/platform">Platform</Link> / {name} <span className="page-subtitle">{range.from} to {range.to}</span></h1>
      <p className="muted small">
        <Link href={`/projects/${encodeURIComponent(name)}`}>Open the project</Link> ·{" "}
        <Link href={`/platform/${encodeURIComponent(name)}?${new URLSearchParams({ all: "1", compare: comparing ? "" : "1" })}`}>{comparing ? "Hide" : "Show"} change vs the period before</Link>
      </p>
      <AskAgentButton project={PLATFORM_SPACE} label="Ask the agent about this project"
        message={`Review the project ${name} with platform_report (project: ${name}): what went well, what cost the most (turns, tokens, failed renders, open FIX findings), and what to do differently next time.`} />

      {report.sections.filter((s) => s.id !== "performance").map((s) => <PlatformSection key={s.id} section={s} changes={changes} />)}

      <section className="card">
        <h2>Renders</h2>
        {renders.length === 0 ? <p className="muted">No render in this period.</p> : (
          <table className="figure-table">
            <thead><tr><th>Started</th><th>Purpose</th><th>Status</th><th>Time</th><th>Shots from cache</th><th>Error</th></tr></thead>
            <tbody>
              {renders.map((r) => (
                <tr key={r.id}>
                  <td className="value muted">{when(r.startedAt)}</td>
                  <td>{r.purpose ?? "—"}</td>
                  <td><span className={`badge ${r.status === "ok" ? "ok" : r.status === "running" ? "running" : "failed"}`}>{r.status}</span></td>
                  <td className="value">{secs(r.seconds)}</td>
                  <td className="value">{r.shots.length ? `${r.shots.filter((s) => s.cached).length} of ${r.shots.length}` : "—"}</td>
                  <td className="small">{r.error ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <h2>FIX findings</h2>
        {outcomes.length === 0 ? <p className="muted">No check raised a FIX in this period.</p> : (
          <table className="figure-table">
            <thead><tr><th>Checked</th><th>File</th><th>Problem</th><th>Now</th></tr></thead>
            <tbody>
              {outcomes.map((o, i) => (
                <tr key={`${o.at}-${o.code}-${i}`}>
                  <td className="value muted">{when(o.at)}</td>
                  <td className="small">{o.file.split(/[\\/]/).pop()}</td>
                  <td>{o.code.replace(/_/g, " ")}{o.inferred && <span className="muted small"> (matched by wording)</span>}</td>
                  <td><span className={`badge ${o.resolved ? "ok" : "failed"}`}>{o.resolved ? "resolved" : "open"}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <h2>Agent turns</h2>
        {turns.length === 0 ? <p className="muted">No turn in this period.</p> : (
          <table className="figure-table">
            <thead><tr><th>Started</th><th>Chat</th><th>From</th><th>Status</th><th>Output</th><th>Context read</th></tr></thead>
            <tbody>
              {[...turns].reverse().slice(0, 60).map((t, i) => (
                <tr key={`${t.startedAt}-${i}`}>
                  <td className="value muted">{when(t.startedAt)}</td>
                  <td>{t.scope ?? "—"}</td>
                  <td>{t.source === "studio" ? "studio" : "you"}</td>
                  <td>{t.limitHit ? <span className="badge failed">limit</span> : t.status}</td>
                  <td className="value">{t.outputTokens === null ? "—" : t.outputTokens.toLocaleString("en-GB")}</td>
                  <td className="value">{t.inputTokens === null ? "—" : ((t.inputTokens ?? 0) + (t.cacheReadTokens ?? 0) + (t.cacheWriteTokens ?? 0)).toLocaleString("en-GB")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {turns.length > 60 && <p className="muted small">The latest 60 of {turns.length} turns.</p>}
      </section>
    </div>
  );
};

export default ProjectPlatformPage;
