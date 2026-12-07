import { readFile } from "node:fs/promises";
import { join } from "node:path";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AskAgentButton } from "@/components/AskAgentButton";
import { ProjectConsole } from "@/components/ProjectConsole";
import { ProjectStream } from "@/components/ProjectStream";
import { VideoHeader } from "@/components/VideoHeader";
import { projectThumbnail } from "@/server/workspace/contentRows";
import { readPackage } from "@/server/youtube/packageFiles";
import { editConversation } from "@/server/agent/conversations";
import { ApprovalControl, PurposeControl } from "@/components/ProjectControls";
import { hasYouTubePage, youTubePagePath } from "@/lib/projectStage";
import { getDb } from "@/server/db/client";
import { approvedRunId } from "@/server/publishing/publishApproval";
import { stageOf, uploadedRunOf } from "@/server/workspace/projectStages";
import { StorageActions } from "@/components/StorageActions";
import { UsageCard } from "@/components/UsageCard";
import { RenderFindings } from "@/components/RenderFindings";
import { currentPlanWindow, videoUsage } from "@/server/agent/usageReport";
import { agentRunner } from "@/server/agent/agentRunner";
import { readConversation } from "@/server/agent/conversationLog";
import { toMediaUrl } from "@/server/media/mediaFiles";
import { isValidProjectName } from "@/server/workspace/projectNames";
import {
  formatBytes, listProjects, loadProject, loadShortProposals, type ProjectOverview, type ShortProposal,
} from "@/server/workspace/projects";
import { paths } from "@/server/workspace/paths";

export const dynamic = "force-dynamic";

interface Shot {
  clip?: string;
  in?: number;
  dur?: number;
  speed?: number;
  route?: { to?: string; overview?: boolean; title?: string };
  text?: { text?: string }[];
}

const readShots = async (project: string): Promise<Shot[]> => {
  try {
    const storyboard = JSON.parse(await readFile(join(paths().projects, project, "storyboard.json"), "utf8")) as { shots?: Shot[] };
    return Array.isArray(storyboard.shots) ? storyboard.shots : [];
  } catch {
    return [];
  }
};

const shotSource = (shot: Shot) =>
  shot.route ? (shot.route.overview ? "Map: overview" : `Map: to ${shot.route.to ?? "?"}`) : shot.clip ?? "–";

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

const proposeMessage = (name: string) =>
  `Propose shorts from this video: run bin/ave propose-shorts ${name}, then show me the options as a numbered ` +
  "list (kind, length, stops, why) with your recommendation. Wait for my pick before making any.";

const makeMessage = (name: string, proposal: ShortProposal) =>
  `Make the short "${proposal.title}" (proposal ${proposal.id}): run bin/ave make-short ${name} ${proposal.id}, ` +
  "rewrite the hook, set crop_x per scene for the vertical frame, show me the storyboard, then render once I approve.";

const ShortsCard = ({ project, shorts, proposals }: { project: ProjectOverview; shorts: ProjectOverview[]; proposals: ShortProposal[] }) => {
  const madeFrom = new Map(shorts.filter((s) => s.shortProposal).map((s) => [s.shortProposal, s]));
  return (
    <div className="card">
      <h2>Shorts <span className="muted small">{shorts.length} made</span></h2>
      {shorts.length > 0 && (
        <ul className="family">
          {shorts.map((s) => (
            <li key={s.name}>
              <Link href={`/projects/${encodeURIComponent(s.name)}`}>{s.title}</Link>
              <span className="muted small">
                {s.lastRender?.durationSeconds ? ` · ${s.lastRender.durationSeconds.toFixed(0)}s` : " · not rendered"}
              </span>
            </li>
          ))}
        </ul>
      )}
      {proposals.length > 0 && (
        <>
          <h3 className="muted small">Proposals</h3>
          <ul className="proposals">
            {proposals.map((p) => (
              <li key={p.id}>
                <div>
                  <span className={`badge ${p.kind === "story" ? "story" : "short"}`}>{p.kind} · ~{Math.round(p.targetSeconds)}s</span>
                  <strong>{p.title}</strong>
                </div>
                <div className="muted small">{p.reason}</div>
                {madeFrom.has(p.id)
                  ? <Link className="badge ok" href={`/projects/${encodeURIComponent(madeFrom.get(p.id)!.name)}`}>made: open</Link>
                  : <AskAgentButton project={project.name} label="Ask the agent to make this" message={makeMessage(project.name, p)} />}
              </li>
            ))}
          </ul>
        </>
      )}
      {project.hasRoute ? (
        <AskAgentButton project={project.name} primary={proposals.length === 0}
          label={proposals.length ? "Propose again" : "Propose route shorts"} message={proposeMessage(project.name)} />
      ) : shorts.length === 0 && (
        <p className="muted small">Ask the agent in the chat to propose shorts from this video.</p>
      )}
    </div>
  );
};

const ProjectPage = async ({ params }: { params: Promise<{ name: string }> }) => {
  const name = decodeURIComponent((await params).name);
  if (!isValidProjectName(name)) notFound();
  const project = await loadProject(name);
  if (!project) notFound();
  const [shots, everyone, proposals] = await Promise.all([readShots(name), listProjects(), loadShortProposals(name)]);
  const shorts = everyone.filter((p) => p.parent === name);
  const chapters = project.lastRender?.chapters ?? [];
  const approved = approvedRunId(getDb(), name);
  const uploadedRun = uploadedRunOf(getDb(), project);
  const stage = stageOf(project, approved, uploadedRun);
  const testVideo = project.lastTest?.outputPath ? toMediaUrl(project.lastTest.outputPath) : null;
  const video = project.lastRender?.outputPath ? toMediaUrl(project.lastRender.outputPath) : null;
  const sheet = project.lastRender?.outputPath ? toMediaUrl(project.lastRender.outputPath.replace(/\.mp4$/, ".check.jpg")) : null;

  return (
    <div className="project">
      <VideoHeader project={name} title={project.title} parent={project.parent} kind={project.kind} stage={stage.stage}
        thumbnail={projectThumbnail(project, readPackage(name)?.data.thumbnail)} active="editor">
        <PurposeControl project={name} purpose={project.purpose} />
      </VideoHeader>
      <ProjectStream project={name}>
      <div className="project-grid">
        <ProjectConsole initialEvents={readConversation(editConversation(name))} initialBusy={agentRunner().isBusy(editConversation(name))} />
        <aside className="side">
          <div className="card">
            <h2>Final render</h2>
            {video ? (
              <>
                <video className={`player ${project.format === "vertical" ? "player-vertical" : ""}`} src={video} controls preload="metadata" />
                <div className="muted small">
                  {project.lastRender?.resolution} · {project.lastRender?.durationSeconds?.toFixed(1)}s
                  {project.lastRender?.loudnessLufs != null && ` · ${project.lastRender.loudnessLufs} LUFS`}
                  {project.lastRender?.is4k === false && <span className="badge failed">not 4K</span>}
                </div>
                <RenderFindings findings={project.lastRender?.findings ?? []} project={name} />
                {sheet && <details><summary className="muted small">frame check</summary><img className="sheet" src={sheet} alt="Frame check" /></details>}
              </>
            ) : project.hasLegacyExport
              ? <p className="muted">This video was rendered before render records existed. Ask the agent to re-render it to review and approve it here.</p>
              : <p className="muted">No final render yet. Test renders appear below; the final one goes to export/.</p>}
            {project.lastRender && (
              <>
                {stage.notes.includes("edited_since_render") && <p className="muted small">The storyboard changed after this render: render again to approve.</p>}
                {stage.notes.includes("approval_outdated") && <p className="muted small">You approved an earlier render; this one needs approving.</p>}
                <ApprovalControl project={name} runId={project.lastRender.runId} approved={stage.stage === "ready"} canApprove={stage.canApprove} />
                {hasYouTubePage(stage.stage) && (
                  <Link className="btn primary" href={youTubePagePath(name)}>
                    {stage.stage === "uploaded" ? "Open its YouTube page" : "Publish to YouTube"}
                  </Link>
                )}
              </>
            )}
            {chapters.length > 0 && (
              <details>
                <summary className="muted small">{chapters.length} chapters (YouTube timestamps)</summary>
                <ol className="chapters">
                  {chapters.map((c) => <li key={c.start}><code>{clock(c.start)}</code> {c.title}</li>)}
                </ol>
              </details>
            )}
          </div>
          {project.lastTest && testVideo && (
            <details className="card">
              <summary><h2 className="inline">Latest test render <span className="muted small">{project.lastTest.durationSeconds?.toFixed(1)}s · not for publishing</span></h2></summary>
              <video className={`player ${project.format === "vertical" ? "player-vertical" : ""}`} src={testVideo} controls preload="none" />
              <p className="muted small">Previews live in this project's working files and are cleared with them.</p>
            </details>
          )}
          {project.kind === "video" && (project.hasRoute || shorts.length > 0) && (
            <ShortsCard project={project} shorts={shorts} proposals={proposals} />
          )}
          <div className="card">
            <h2>Storyboard <span className="muted small">{shots.length} shots · {project.format ?? "?"}</span></h2>
            {shots.length === 0 ? <p className="muted">No shots yet.</p> : (
              <table className="shots">
                <thead><tr><th>#</th><th>Source</th><th>In</th><th>Len</th><th>Text</th></tr></thead>
                <tbody>
                  {shots.map((shot, i) => (
                    <tr key={i}>
                      <td>{i + 1}</td>
                      <td>{shotSource(shot)}</td>
                      <td>{shot.in ?? (shot.route ? "–" : 0)}</td>
                      <td>{shot.dur ?? "–"}{shot.speed && shot.speed !== 1 ? ` ×${shot.speed}` : ""}</td>
                      <td>{(shot.text ?? []).map((t) => t.text).filter(Boolean).join(" · ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <UsageCard usage={videoUsage(getDb(), [name, ...shorts.map((s) => s.name)])} shortCount={shorts.length}
            window={currentPlanWindow(getDb())} />
          <div className="card">
            <h2>Storage</h2>
            <p className="muted small">Working files: {formatBytes(project.workingBytes)} (safe to clear; re-rendering rebuilds them)</p>
            <StorageActions project={name} workingBytes={project.workingBytes} />
          </div>
        </aside>
      </div>
      </ProjectStream>
    </div>
  );
};

export default ProjectPage;
