/** Projects with their stage (lib/projectStage.ts), approval and archive state, for the pages. */
import { projectStage, type StageResult, type UploadState } from "@/lib/projectStage";
import { projectStatus, type ProjectStatus } from "@/lib/projectStatus";
import { youTubeVisibility, type Visibility } from "@/lib/youtubeVisibility";
import { agentRunner } from "@/server/agent/agentRunner";
import { waitingScopes, waitingSince } from "@/server/agent/approvals";
import { SCOPES, type Scope } from "@/server/agent/conversations";
import type { StudioDb } from "@/server/db/client";
import { approvedAt, approvedRunId } from "@/server/publishing/publishApproval";
import { projectStatuses } from "@/server/storage/projectStorage";
import { projectVideo, videosOfProject } from "@/server/analytics/store";
import { currentRenderUpload, doneUploadFor, latestUpload } from "@/server/youtube/uploadStore";
import type { ProjectOverview } from "@/server/workspace/projects";

export interface StagedProject {
  project: ProjectOverview;
  stage: StageResult;
  approvedRunId: string | null;
  archived: boolean;
  /** The newest upload of the current final render, if there is one. */
  upload: UploadState | null;
  /** The project's chats waiting for the creator's answer. */
  waiting: Scope[];
  /** The one status shown for it everywhere (lib/projectStatus.ts). */
  status: ProjectStatus;
}

/**
 * The run that is on YouTube, if any: the current final render uploaded by the studio, or (for a short
 * posted from the YouTube app with a trending sound) a channel video linked to the project.
 */
export const uploadedRunOf = (db: StudioDb, project: Pick<ProjectOverview, "name" | "lastRender">): string | null => {
  const runId = project.lastRender?.runId;
  if (!runId) return null;
  if (doneUploadFor(db, project.name, runId)) return runId;
  return videosOfProject(db, project.name).length ? runId : null;
};

export const stageOf = (project: ProjectOverview, approved: string | null, uploadedRunId: string | null = null): StageResult =>
  projectStage({
    purpose: project.purpose,
    lastRender: project.lastRender,
    renderingNow: project.lastRun?.status === "running" && project.lastRun.command === "render" && project.lastRun.purpose === "final",
    approvedRunId: approved,
    storyboardChangedAt: project.storyboardChangedAt,
    hasLegacyExport: project.hasLegacyExport,
    uploadedRunId,
  });

/** The newest upload, only when it is of the project's current final render (an older render's upload says nothing). */
export const currentUpload = (db: StudioDb, project: ProjectOverview): UploadState | null => {
  const latest = project.lastRender ? latestUpload(db, project.name) : undefined;
  if (!latest || latest.runId !== project.lastRender?.runId) return null;
  return {
    status: latest.status, bytesSent: latest.bytesSent, totalBytes: latest.totalBytes,
    processing: latest.processing, processingPercent: latest.processingPercent, processingReason: latest.processingReason,
  };
};

/**
 * When the newest final render failed, if it failed after the last good one. Looks at the newest FINAL
 * render run, so a test render or a scan run afterwards can't hide a failure; a stop by the creator isn't one.
 */
export const renderFailedAt = (project: Pick<ProjectOverview, "lastFinalRenderRun" | "lastRender">): string | null => {
  const run = project.lastFinalRenderRun;
  if (!run || (run.status !== "failed" && run.status !== "interrupted")) return null;
  const at = run.finishedAt ?? run.startedAt;
  if (!at || Number.isNaN(Date.parse(at))) return null;
  const good = project.lastRender ? Date.parse(project.lastRender.renderedAt) : Number.NaN;
  return Number.isNaN(good) || Date.parse(at) > good ? at : null;
};

/** What is live for a project right now, outside its files: chats waiting for the creator, the agent working. */
export interface LiveState {
  waitingSince: string | null;
  agentBusy: boolean;
}

export const liveStateOf = (owner: string): LiveState => ({
  waitingSince: waitingSince(owner),
  agentBusy: SCOPES.some((scope) => agentRunner().isBusy({ owner, scope })),
});

/** A project's one status from its stage, its runs and what is live now. */
export const statusOf = (
  project: ProjectOverview, stage: StageResult, live: LiveState, approvedAt: string | null, youtube: Visibility | null,
): ProjectStatus =>
  projectStatus({
    stage,
    ...live,
    renderFailedAt: renderFailedAt(project),
    renderedAt: project.lastRender?.renderedAt ?? null,
    approvedAt,
    youtube,
  });

/** Who can see the project's video on YouTube, from the last channel sync (null when it isn't on YouTube). */
export const youTubeOf = (db: StudioDb, project: Pick<ProjectOverview, "name" | "lastRender">, stage: StageResult): Visibility | null => {
  if (stage.stage !== "uploaded") return null;
  const upload = currentRenderUpload(db, project.name, project.lastRender?.runId);
  const video = projectVideo(db, project.name, upload?.status === "done" ? upload.youtubeId : null);
  return youTubeVisibility(video ? { privacy: video.privacy, publishAt: video.publishAt, syncedAt: video.syncedAt } : null);
};

export const stageProjects = (projects: ProjectOverview[], db: StudioDb): StagedProject[] => {
  const statuses = projectStatuses(db);
  return projects.map((project) => {
    const approved = approvedRunId(db, project.name);
    const uploaded = uploadedRunOf(db, project);
    const stage = stageOf(project, approved, uploaded);
    return {
      project,
      stage,
      status: statusOf(project, stage, liveStateOf(project.name), approvedAt(db, project.name), youTubeOf(db, project, stage)),
      approvedRunId: approved,
      archived: statuses.get(project.name) === "archived",
      upload: currentUpload(db, project),
      waiting: waitingScopes(project.name),
    };
  });
};
