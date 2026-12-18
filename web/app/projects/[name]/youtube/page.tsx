import { join } from "node:path";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AppPostCard } from "@/components/AppPostCard";
import { CreatorEditsCard } from "@/components/CreatorEditsCard";
import { packageEdits } from "@/server/analytics/packageEdits";
import { ProjectConsole } from "@/components/ProjectConsole";
import { ProjectStream } from "@/components/ProjectStream";
import { VideoHeader } from "@/components/VideoHeader";
import { projectThumbnail } from "@/server/workspace/contentRows";
import { YouTubeCard } from "@/components/YouTubeCard";
import { hasYouTubePage, STAGE_LABELS } from "@/lib/projectStage";
import { YOUTUBE_ACCOUNT_PATH } from "@/lib/routes";
import { agentRunner } from "@/server/agent/agentRunner";
import { conversation } from "@/server/agent/conversations";
import { readConversation } from "@/server/agent/conversationLog";
import { getDb } from "@/server/db/client";
import { toMediaUrl } from "@/server/media/mediaFiles";
import { approvedAt, approvedRunId } from "@/server/publishing/publishApproval";
import { paths } from "@/server/workspace/paths";
import { isValidProjectName } from "@/server/workspace/projectNames";
import { liveStateOf, stageOf, statusOf, uploadedRunOf, youTubeOf } from "@/server/workspace/projectStages";
import { descriptionPreview } from "@/lib/packagePreview";
import { youTubeQuickReplies } from "@/lib/quickReplies";
import { loadProject } from "@/server/workspace/projects";
import { readPackage, thumbnailOptions } from "@/server/youtube/packageFiles";
import { projectReadiness } from "@/server/youtube/projectReadiness";
import { readSoundPlan } from "@/server/analytics/music";
import { videosOfProject } from "@/server/analytics/store";
import { appVersion, linkCandidates } from "@/server/youtube/appPost";
import { currentRenderUpload, toUploadView } from "@/server/youtube/uploadStore";

export const dynamic = "force-dynamic";

const YOUTUBE_HINT = (
  <>
    This is the video&apos;s YouTube chat: thumbnails, title, description and tags. Try <em>“Prepare the YouTube package”</em>,
    <em> “Make the title shorter”</em> or <em>“Remake thumbnail 1 with the text 13 STOPS / ONE DAY”</em>. Edits and renders
    stay in the project chat.
  </>
);

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/**
 * One video's way to YouTube: its own agent chat (the YouTube scope: packaging only), the approved
 * render, the package (title, description, tags, thumbnail) and the private upload, followed through
 * YouTube's processing. Only approved or uploaded videos have this page (hasYouTubePage); the projects
 * page links here from each of them.
 */
const YouTubePage = async ({ params }: { params: Promise<{ name: string }> }) => {
  const name = decodeURIComponent((await params).name);
  if (!isValidProjectName(name)) notFound();
  const project = await loadProject(name);
  if (!project) notFound();
  const db = getDb();
  const uploadedRun = uploadedRunOf(db, project);
  const stage = stageOf(project, approvedRunId(db, name), uploadedRun);
  const projectPath = `/projects/${encodeURIComponent(name)}`;

  const header = (
    <VideoHeader project={name} title={project.title} parent={project.parent} kind={project.kind} stage={stage.stage}
      status={statusOf(project, stage, liveStateOf(name), approvedAt(getDb(), name), youTubeOf(getDb(), project, stage))} thumbnail={projectThumbnail(project, readPackage(name)?.data.thumbnail)} active="youtube" />
  );

  if (!hasYouTubePage(stage.stage) || !project.lastRender) {
    return (
      <div className="project">
        {header}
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
  const upload = currentRenderUpload(db, name, project.lastRender.runId);
  const chat = conversation(name, "youtube");
  const short = project.kind === "short" || project.format === "vertical";
  const app = short ? appVersion(name) : null;
  const plan = short ? readSoundPlan(name) : null;
  const thumbs = thumbnailOptions(name)
    .map((path) => ({ path, url: toMediaUrl(join(paths().projects, name, path)) ?? "" }))
    .filter((t) => t.url);
  const chosen = thumbs.find((t) => t.path === pkg?.data.thumbnail) ?? null;
  const video = project.lastRender.outputPath ? toMediaUrl(project.lastRender.outputPath) : null;
  const chapters = project.lastRender.chapters ?? [];
  const vertical = project.format === "vertical";

  return (
    <div className="project">
      {header}
      {!readiness.connected && (
        <div className="banner warn-banner">
          YouTube isn&apos;t connected. <Link href={YOUTUBE_ACCOUNT_PATH}>Connect your channel</Link> to upload; you can prepare and approve the package meanwhile.
        </div>
      )}
      <ProjectStream project={name} scope="youtube">
      <div className="project-grid">
        <ProjectConsole initialEvents={readConversation(chat)} initialBusy={agentRunner().isBusy(chat)}
          emptyHint={YOUTUBE_HINT} quickReplies={youTubeQuickReplies(pkg !== null)} />
        <aside className="side">
          {short && (
            <AppPostCard project={name} plan={plan} connected={readiness.connected}
              app={app ? { url: toMediaUrl(app.path) ?? "", madeAt: app.madeAt, durationSeconds: app.durationSeconds } : null}
              appIsCurrent={Boolean(app && project.lastRender && app.madeAt >= project.lastRender.renderedAt)}
              linked={videosOfProject(db, name).map((v) => ({ youtubeId: v.youtubeId, title: v.title }))}
              candidates={linkCandidates(db, name, app).map((v) => ({ youtubeId: v.youtubeId, title: v.title, publishedAt: v.publishedAt,
                durationSeconds: v.durationSeconds, thumbnailUrl: v.thumbnailUrl, lengthMatches: v.lengthMatches }))} />
          )}
          <YouTubeCard project={name} pkg={pkg?.data ?? null} thumbnails={thumbs}
            packageSubject={readiness.packageSubject} packageApproved={readiness.packageApproved}
            packageForThisRender={readiness.packageForThisRender} problems={readiness.problems} blockers={readiness.blockers}
            upload={upload ? toUploadView(upload) : null} visibility={youTubeOf(db, project, stage)}
            description={pkg ? descriptionPreview({
              written: pkg.data.description,
              upload: upload ? { status: upload.status, snippet: (upload.metadata as { snippet?: Record<string, unknown> }).snippet ?? null } : null,
              finalSnippet: readiness.metadata?.snippet ?? null,
              problems: readiness.problems,
            }) : null} />
          <CreatorEditsCard edits={packageEdits(db, { project: name })} />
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
        </aside>
      </div>
      </ProjectStream>
    </div>
  );
};

export default YouTubePage;
