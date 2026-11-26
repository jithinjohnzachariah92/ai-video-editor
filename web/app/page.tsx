import Link from "next/link";

import { NewProjectForm } from "@/components/NewProjectForm";
import { StorageActions } from "@/components/StorageActions";
import { getDb } from "@/server/db/client";
import { projectStatuses } from "@/server/storage/projectStorage";
import { folderSize, formatBytes, freeDiskBytes, groupFamilies, listProjects, type ProjectOverview } from "@/server/workspace/projects";
import { paths } from "@/server/workspace/paths";

// Reads the media workspace on every request: never prerender at build time.
export const dynamic = "force-dynamic";

const RunBadge = ({ project }: { project: ProjectOverview }) => {
  const run = project.lastRun;
  if (!run) return <span className="badge muted">no runs yet</span>;
  if (run.status === "running") {
    const progress = run.shotsTotal ? ` · ${run.shotsDone}/${run.shotsTotal} shots` : "";
    return <span className="badge running">running · {run.currentStage ?? "…"}{progress}</span>;
  }
  if (run.status === "failed") return <span className="badge failed" title={run.error ?? ""}>failed</span>;
  return <span className="badge ok">ok{run.seconds !== null ? ` · ${Math.round(run.seconds)}s` : ""}</span>;
};

const formatDuration = (seconds: number | null) =>
  seconds === null ? "–" : `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;

const databaseStatus = (): { label: string; statuses: Map<string, "active" | "archived"> } => {
  try {
    return { label: "ready", statuses: projectStatuses(getDb()) };
  } catch (error) {
    return { label: `error: ${(error as Error).message}`, statuses: new Map() };
  }
};

const HomePage = async () => {
  const [projects, sharedBytes, freeBytes] = await Promise.all([listProjects(), folderSize(paths().sharedWorking), freeDiskBytes()]);
  const workingTotal = projects.reduce((sum, p) => sum + p.workingBytes, 0) + sharedBytes;
  const { label: db, statuses } = databaseStatus();

  return (
    <>
      <section className="summary">
        <div>
          <h1>Projects</h1>
          <p className="muted">Media workspace: <code>{paths().home}</code></p>
          <p><Link href="/ideas" className="btn">What could my footage become? Get video ideas →</Link></p>
        </div>
        <dl className="stats">
          <div><dt>Projects</dt><dd>{projects.length}</dd></div>
          <div><dt>Working files</dt><dd>{formatBytes(workingTotal)}</dd></div>
          <div><dt>Free disk</dt><dd>{freeBytes === null ? "–" : formatBytes(freeBytes)}</dd></div>
          <div><dt>Database</dt><dd className={db === "ready" ? "" : "error"}>{db}</dd></div>
        </dl>
      </section>
      <NewProjectForm />

      {projects.length === 0 ? (
        <p className="empty">No projects yet. Create one above, then tell the agent what to make.</p>
      ) : (
        <table className="projects">
          <thead>
            <tr>
              <th>Project</th><th>Format</th><th>Shots</th><th>Last render</th><th>Length</th>
              <th>Output</th><th>Last run</th><th className="num">Working files</th><th />
            </tr>
          </thead>
          <tbody>
            {groupFamilies(projects).map(({ project: p, depth }) => (
              <tr key={p.name} className={depth ? "child" : ""}>
                <td>
                  {depth === 1 && <span className="tree" aria-hidden>└</span>}
                  {p.kind === "short" && <span className="badge short">short</span>}
                  <Link href={`/projects/${encodeURIComponent(p.name)}`}><strong>{p.title}</strong></Link>
                  {statuses.get(p.name) === "archived" && <span className="badge muted">archived</span>}
                  {p.title !== p.name && <div className="muted small">{p.name}</div>}
                </td>
                <td>{p.format ?? "–"}</td>
                <td>{p.shotCount}</td>
                <td>{p.lastRender ? new Date(p.lastRender.renderedAt).toLocaleString("en-GB") : "–"}</td>
                <td>{formatDuration(p.lastRender?.durationSeconds ?? null)}</td>
                <td>
                  {p.lastRender?.resolution ?? "–"}
                  {p.lastRender?.is4k === false && <span className="badge failed">not 4K</span>}
                </td>
                <td><RunBadge project={p} /></td>
                <td className="num">{formatBytes(p.workingBytes)}</td>
                <td><StorageActions project={p.name} workingBytes={p.workingBytes} archived={statuses.get(p.name) === "archived"} /></td>
              </tr>
            ))}
            <tr className="shared">
              <td colSpan={7} className="muted">Shared caches (scans, transcripts, map data)</td>
              <td className="num">{formatBytes(sharedBytes)}</td>
              <td />
            </tr>
          </tbody>
        </table>
      )}
    </>
  );
};

export default HomePage;
