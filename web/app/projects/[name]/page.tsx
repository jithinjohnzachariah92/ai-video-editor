import { readFile } from "node:fs/promises";
import { join } from "node:path";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ProjectConsole } from "@/components/ProjectConsole";
import { StorageActions } from "@/components/StorageActions";
import { agentRunner } from "@/server/agent/agentRunner";
import { readConversation } from "@/server/agent/conversationLog";
import { toMediaUrl } from "@/server/media/mediaFiles";
import { isValidProjectName } from "@/server/workspace/projectNames";
import { formatBytes, loadProject } from "@/server/workspace/projects";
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

const ProjectPage = async ({ params }: { params: Promise<{ name: string }> }) => {
  const name = decodeURIComponent((await params).name);
  if (!isValidProjectName(name)) notFound();
  const project = await loadProject(name);
  if (!project) notFound();
  const shots = await readShots(name);
  const video = project.lastRender?.outputPath ? toMediaUrl(project.lastRender.outputPath) : null;
  const sheet = project.lastRender?.outputPath ? toMediaUrl(project.lastRender.outputPath.replace(/\.mp4$/, ".check.jpg")) : null;

  return (
    <div className="project">
      <div className="crumbs"><Link href="/">Projects</Link> / <strong>{project.title}</strong></div>
      <div className="project-grid">
        <ProjectConsole project={name} initialEvents={readConversation(name)} initialBusy={agentRunner().isBusy(name)} />
        <aside className="side">
          <div className="card">
            <h2>Latest render</h2>
            {video ? (
              <>
                <video className={`player ${project.format === "vertical" ? "player-vertical" : ""}`} src={video} controls preload="metadata" />
                <div className="muted small">
                  {project.lastRender?.resolution} · {project.lastRender?.durationSeconds?.toFixed(1)}s
                  {project.lastRender?.loudnessLufs != null && ` · ${project.lastRender.loudnessLufs} LUFS`}
                  {project.lastRender?.is4k === false && <span className="badge failed">not 4K</span>}
                </div>
                {sheet && <details><summary className="muted small">frame check</summary><img className="sheet" src={sheet} alt="Frame check" /></details>}
              </>
            ) : <p className="muted">No render with a manifest yet. Ask the agent to render, or re-render an older project.</p>}
          </div>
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
          <div className="card">
            <h2>Storage</h2>
            <p className="muted small">Working files: {formatBytes(project.workingBytes)} (safe to clear; re-rendering rebuilds them)</p>
            <StorageActions project={name} workingBytes={project.workingBytes} />
          </div>
        </aside>
      </div>
    </div>
  );
};

export default ProjectPage;
