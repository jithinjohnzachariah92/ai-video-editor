/** Projects with their stage (lib/projectStage.ts), approval and archive state, for the pages. */
import { projectStage, type StageResult, type UploadState } from "@/lib/projectStage";
import { waitingScopes } from "@/server/agent/approvals";
import type { Scope } from "@/server/agent/conversations";
import type { StudioDb } from "@/server/db/client";
import { approvedRunId } from "@/server/publishing/publishApproval";
import { projectStatuses } from "@/server/storage/projectStorage";
import { videosOfProject } from "@/server/analytics/store";
import { doneUploadFor, latestUpload } from "@/server/youtube/uploadStore";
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

export const stageProjects = (projects: ProjectOverview[], db: StudioDb): StagedProject[] => {
  const statuses = projectStatuses(db);
  return projects.map((project) => {
    const approved = approvedRunId(db, project.name);
    const uploaded = uploadedRunOf(db, project);
    return {
      project,
      stage: stageOf(project, approved, uploaded),
      approvedRunId: approved,
      archived: statuses.get(project.name) === "archived",
      upload: currentUpload(db, project),
      waiting: waitingScopes(project.name),
    };
  });
};
