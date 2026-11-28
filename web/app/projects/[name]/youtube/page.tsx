import { join } from "node:path";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ProjectPulse } from "@/components/ProjectPulse";
import { YouTubeCard } from "@/components/YouTubeCard";
import { hasYouTubePage, STAGE_LABELS } from "@/lib/projectStage";
import { agentRunner } from "@/server/agent/agentRunner";
import { getDb } from "@/server/db/client";
import { toMediaUrl } from "@/server/media/mediaFiles";
import { approvedRunId } from "@/server/publishing/publishApproval";
import { paths } from "@/server/workspace/paths";
import { isValidProjectName } from "@/server/workspace/projectNames";
import { stageOf } from "@/server/workspace/projectStages";
import { loadProject } from "@/server/workspace/projects";
import { readPackage, thumbnailOptions } from "@/server/youtube/packageFiles";
import { projectReadiness } from "@/server/youtube/projectReadiness";
import { doneUploadFor, latestUpload } from "@/server/youtube/uploadStore";

export const dynamic = "force-dynamic";

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/**
 * One video's way to YouTube: the approved render, its package (title, description, tags, thumbnail)
 * and the private upload. Only approved or uploaded videos have this page (hasYouTubePage); the
 * landing page links here from each of them.
 */
const YouTubePage = async ({ params }: { params: Promise<{ name: string }> }) => {
  const name = decodeURIComponent((await params).name);
  if (!isValidProjectName(name)) notFound();
  const project = await loadProject(name);
  if (!project) notFound();
  const db = getDb();
  const uploadedRun = project.lastRender ? doneUploadFor(db, name, project.lastRender.runId)?.runId ?? null : null;
  const stage = stageOf(project, approvedRunId(db, name), uploadedRun);
  const projectPath = `/projects/${encodeURIComponent(name)}`;

  const crumbs = (
    <div className="crumbs">
      <Link href="/">Projects</Link> /{" "}
      {project.parent && <><Link href={`/projects/${encodeURIComponent(project.parent)}`}>{project.parent}</Link> / </>}
      <Link href={projectPath}>{project.title}</Link> / <strong>YouTube</strong>
      {project.kind === "short" && <span className="badge short">short</span>}
      <span className={`badge stage-${stage.stage}`}>{STAGE_LABELS[stage.stage]}</span>
    </div>
  );

  if (!hasYouTubePage(stage.stage) || !project.lastRender) {
    return (
      <div className="project">
        {crumbs}
        <div className="card narrow">
          <h2>Not approved for YouTube yet</h2>
          <p className="muted">
            A video gets its YouTube page once you approve its final 4K render. This one is{" "}
            <strong>{STAGE_LABELS[stage.stage]}</strong>.
          </p>
          <Link className="btn primary" href={projectPath}>Open the project</Link>
        </div>
      </div>
    );
  }

  const readiness = await projectReadiness(name);
  if (!readiness) notFound();
  const pkg = readPackage(name);
  // only this render's uploads count: an earlier render's upload says nothing about this one
  const latest = latestUpload(db, name);
  const upload = latest?.runId === project.lastRender.runId ? latest : undefined;
  const thumbs = thumbnailOptions(name)
    .map((path) => ({ path, url: toMediaUrl(join(paths().projects, name, path)) ?? "" }))
    .filter((t) => t.url);
  const chosen = thumbs.find((t) => t.path === pkg?.data.thumbnail) ?? null;
  const video = project.lastRender.outputPath ? toMediaUrl(project.lastRender.outputPath) : null;
  const chapters = project.lastRender.chapters ?? [];
  const vertical = project.format === "vertical";

  return (
    <div className="project">
      {crumbs}
      {!readiness.connected && (
        <div className="banner warn-banner">
          YouTube isn&apos;t connected. <Link href="/youtube">Connect your channel</Link> to upload; you can prepare and approve the package meanwhile.
        </div>
      )}
      <ProjectPulse project={name} initialBusy={agentRunner().isBusy(name)} />
      <div className="project-grid youtube-grid">
        <section className="side">
          <div className="card">
            <h2>Approved render <span className="muted small">{project.lastRender.resolution} · {clock(project.lastRender.durationSeconds ?? 0)}</span></h2>
            {video
              ? <video className={`player ${vertical ? "player-vertical" : ""}`} src={video} controls preload="metadata" />
              : <p className="muted">The render file is missing.</p>}
            {chapters.length > 0 && (
              <details>
                <summary className="muted small">{chapters.length} chapters (go into the description as {"{{chapters}}"})</summary>
                <ol className="chapters">
                  {chapters.map((c) => <li key={c.start}><code>{clock(c.start)}</code> {c.title}</li>)}
                </ol>
              </details>
            )}
          </div>
          {pkg && (
            <div className="card">
              <h2>How it shows on YouTube</h2>
              <div className={`yt-preview ${vertical ? "yt-preview-vertical" : ""}`}>
                {chosen ? <img src={chosen.url} alt="Chosen thumbnail" /> : <div className="yt-preview-empty muted small">no thumbnail chosen</div>}
                <div className="yt-preview-title">{pkg.data.title}</div>
              </div>
              <p className="muted small">Uploads are private: make the video public or schedule it in YouTube Studio when you&apos;re ready.</p>
            </div>
          )}
        </section>
        <aside className="side">
          <YouTubeCard project={name} pkg={pkg?.data ?? null} thumbnails={thumbs}
            packageSubject={readiness.packageSubject} packageApproved={readiness.packageApproved}
            packageForThisRender={readiness.packageForThisRender} problems={readiness.problems} blockers={readiness.blockers}
            upload={upload ? {
              id: upload.id, runId: upload.runId, status: upload.status, bytesSent: upload.bytesSent, totalBytes: upload.totalBytes,
              youtubeId: upload.youtubeId, error: upload.error, thumbnailStatus: upload.thumbnailStatus, thumbnailError: upload.thumbnailError,
            } : null} />
        </aside>
      </div>
    </div>
  );
};

export default YouTubePage;
