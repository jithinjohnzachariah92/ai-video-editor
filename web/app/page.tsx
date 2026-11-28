import Link from "next/link";

import { NewProjectForm } from "@/components/NewProjectForm";
import { StorageActions } from "@/components/StorageActions";
import { YouTubeCta } from "@/components/YouTubeCta";
import { STAGE_LABELS, type Stage } from "@/lib/projectStage";
import { scopePath } from "@/server/agent/conversations";
import { getDb } from "@/server/db/client";
import { paths } from "@/server/workspace/paths";
import { stageProjects, type StagedProject } from "@/server/workspace/projectStages";
import { folderSize, formatBytes, freeDiskBytes, groupFamilies, listProjects, type ProjectOverview } from "@/server/workspace/projects";

// Reads the media workspace on every request: never prerender at build time.
export const dynamic = "force-dynamic";

const formatDuration = (seconds: number | null | undefined) =>
  seconds == null ? "–" : `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;

const when = (iso: string | undefined) => (iso ? new Date(iso).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" }) : "–");

const NOTE_TEXT = {
  edited_since_render: "storyboard edited since this render",
  approval_outdated: "approved an older render",
  not_4k: "not 4K",
} as const;

const RunBadge = ({ project }: { project: ProjectOverview }) => {
  const run = project.lastRun;
  if (!run) return <span className="muted small">–</span>;
  if (run.status === "running") {
    const progress = run.shotsTotal ? ` ${run.shotsDone}/${run.shotsTotal}` : "";
    return <span className="badge running">{run.purpose === "test" ? "test " : ""}rendering{progress}</span>;
  }
  if (run.status === "failed") return <span className="badge failed" title={run.error ?? ""}>failed</span>;
  if (run.status === "interrupted") return <span className="badge failed" title={run.error ?? ""}>interrupted</span>;
  return <span className="muted small">{run.purpose === "test" ? "test " : ""}{run.status === "stopped" ? "stopped" : "ok"}</span>;
};

const StageBadge = ({ stage }: { stage: Stage }) => <span className={`badge stage-${stage}`}>{STAGE_LABELS[stage]}</span>;

/** The way to this project's YouTube page; only approved or uploaded videos have one. */
const YouTubeCell = ({ item }: { item: StagedProject }) =>
  <YouTubeCta project={item.project.name} stage={item.stage.stage} upload={item.upload} />;

/** A chat of this project waits for the creator's answer: link straight to it. */
const WaitingBadge = ({ item }: { item: StagedProject }) => item.waiting.length === 0 ? null : (
  <div>
    {item.waiting.map((scope) => (
      <Link key={scope} className="badge warn-badge" href={scopePath({ owner: item.project.name, scope })}>
        {scope === "youtube" ? "YouTube chat" : "chat"} needs your answer
      </Link>
    ))}
  </div>
);

const Row = ({ item, depth, parentInSection, youtube }: { item: StagedProject; depth: 0 | 1; parentInSection: boolean; youtube: boolean }) => {
  const { project: p, stage } = item;
  return (
    <tr className={depth ? "child" : ""}>
      <td>
        {depth === 1 && <span className="tree" aria-hidden>└</span>}
        {p.kind === "short" && <span className="badge short">short</span>}
        <Link href={`/projects/${encodeURIComponent(p.name)}`}><strong>{p.title}</strong></Link>
        {p.title !== p.name && <div className="muted small">{p.name}</div>}
        {p.parent && !parentInSection && <div className="muted small">from {p.parent}</div>}
      </td>
      <td>
        <StageBadge stage={stage.stage} />
        <WaitingBadge item={item} />
        {stage.notes.map((n) => <div key={n} className="muted small">{NOTE_TEXT[n]}</div>)}
      </td>
      <td>{p.format ?? "–"}</td>
      <td>{formatDuration(p.lastRender?.durationSeconds)}</td>
      <td>{p.lastRender ? `${when(p.lastRender.renderedAt)} · ${p.lastRender.resolution ?? ""}` : "–"}</td>
      <td><RunBadge project={p} /></td>
      {youtube && <td><YouTubeCell item={item} /></td>}
      <td className="num">{formatBytes(p.workingBytes)}</td>
      <td><StorageActions project={p.name} workingBytes={p.workingBytes} archived={item.archived} /></td>
    </tr>
  );
};

const STAGE_ORDER: Stage[] = ["rendering", "rendered", "legacy", "draft", "ready", "uploaded", "test"];

const Section = ({ title, hint, items, empty, youtube = false }: {
  title: string; hint: string; items: StagedProject[]; empty?: string;
  /** Show the YouTube column (sections of approved or uploaded videos). */
  youtube?: boolean;
}) => {
  const byName = new Map(items.map((i) => [i.project.name, i]));
  const sorted = [...items].sort((a, b) => STAGE_ORDER.indexOf(a.stage.stage) - STAGE_ORDER.indexOf(b.stage.stage));
  const rows = groupFamilies(sorted.map((i) => i.project)).map(({ project, depth }) => ({ item: byName.get(project.name)!, depth }));
  return (
    <section className="stage-section">
      <h2>{title} <span className="muted small">{items.length}</span></h2>
      <p className="muted small">{hint}</p>
      {items.length === 0 ? <p className="empty small">{empty}</p> : (
        <table className="projects">
          <thead>
            <tr><th>Project</th><th>Stage</th><th>Format</th><th>Length</th><th>Final render</th><th>Last run</th>{youtube && <th>YouTube</th>}<th className="num">Working files</th><th /></tr>
          </thead>
          <tbody>
            {rows.map(({ item, depth }) => (
              <Row key={item.project.name} item={item} depth={depth} parentInSection={Boolean(item.project.parent && byName.has(item.project.parent))} youtube={youtube} />
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
};

const HomePage = async () => {
  const [projects, sharedBytes, freeBytes] = await Promise.all([listProjects(), folderSize(paths().sharedWorking), freeDiskBytes()]);
  let staged: StagedProject[] = [];
  let dbError: string | null = null;
  try {
    staged = stageProjects(projects, getDb());
  } catch (error) {
    dbError = (error as Error).message;
  }
  const workingTotal = projects.reduce((sum, p) => sum + p.workingBytes, 0) + sharedBytes;
  const active = staged.filter((s) => !s.archived);
  const ready = active.filter((s) => s.stage.stage === "ready");
  const inProgress = active.filter((s) => !["ready", "uploaded", "test"].includes(s.stage.stage));
  const onYouTube = active.filter((s) => s.stage.stage === "uploaded");
  const tests = active.filter((s) => s.stage.stage === "test");
  const archived = staged.filter((s) => s.archived);

  return (
    <>
      <section className="summary">
        <div>
          <h1>Projects</h1>
          <div className="actions-row">
            <Link href="/ideas" className="btn primary">Get video ideas from my footage</Link>
            <details className="new-project-panel">
              <summary className="btn">New project</summary>
              <NewProjectForm />
            </details>
          </div>
        </div>
        <dl className="stats">
          <div><dt>Ready</dt><dd>{ready.length}</dd></div>
          <div><dt>On YouTube</dt><dd>{onYouTube.length}</dd></div>
          <div><dt>In progress</dt><dd>{inProgress.length}</dd></div>
          <div><dt>Working files</dt><dd>{formatBytes(workingTotal)}</dd></div>
          <div><dt>Free disk</dt><dd>{freeBytes === null ? "–" : formatBytes(freeBytes)}</dd></div>
        </dl>
      </section>
      {dbError && <div className="banner error-banner">Database: {dbError}</div>}

      <Section title="Ready to publish" items={ready} youtube
        hint="Final 4K renders you approved for YouTube. Publish to YouTube opens each video's YouTube page: package, thumbnail and private upload."
        empty="Nothing approved yet. Open a rendered video and click Approve for YouTube." />
      {onYouTube.length > 0 && (
        <Section title="On YouTube" items={onYouTube} youtube
          hint="Uploaded as private. Make them public (or schedule them) in YouTube Studio when you're ready." />
      )}
      <Section title="In progress" items={inProgress}
        hint="Drafts, renders running, and final renders waiting for your approval."
        empty="No videos in progress. Get ideas from your footage or start a new project." />

      <details className="stage-section folded">
        <summary><h2>Tests &amp; scratch <span className="muted small">{tests.length}</span></h2></summary>
        <Section title="" items={tests} hint="Projects marked as tests. Previews of a real video live inside that project (test renders)." empty="No test projects." />
      </details>
      {archived.length > 0 && (
        <details className="stage-section folded">
          <summary><h2>Archived <span className="muted small">{archived.length}</span></h2></summary>
          <Section title="" items={archived} hint="Working files cleared; storyboard and exports kept." />
        </details>
      )}

      <p className="muted small footer-note">
        Media workspace: <code>{paths().home}</code> · shared caches (scans, transcripts, map data): {formatBytes(sharedBytes)}
      </p>
    </>
  );
};

export default HomePage;
