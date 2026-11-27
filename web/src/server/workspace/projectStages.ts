/** Projects with their stage (lib/projectStage.ts), approval and archive state, for the pages. */
import { projectStage, type StageResult } from "@/lib/projectStage";
import type { StudioDb } from "@/server/db/client";
import { approvedRunId } from "@/server/publishing/publishApproval";
import { projectStatuses } from "@/server/storage/projectStorage";
import type { ProjectOverview } from "@/server/workspace/projects";

export interface StagedProject {
  project: ProjectOverview;
  stage: StageResult;
  approvedRunId: string | null;
  archived: boolean;
}

export const stageOf = (project: ProjectOverview, approved: string | null): StageResult =>
  projectStage({
    purpose: project.purpose,
    lastRender: project.lastRender,
    renderingNow: project.lastRun?.status === "running" && project.lastRun.command === "render" && project.lastRun.purpose === "final",
    approvedRunId: approved,
    storyboardChangedAt: project.storyboardChangedAt,
    hasLegacyExport: project.hasLegacyExport,
  });

export const stageProjects = (projects: ProjectOverview[], db: StudioDb): StagedProject[] => {
  const statuses = projectStatuses(db);
  return projects.map((project) => {
    const approved = approvedRunId(db, project.name);
    return { project, stage: stageOf(project, approved), approvedRunId: approved, archived: statuses.get(project.name) === "archived" };
  });
};
