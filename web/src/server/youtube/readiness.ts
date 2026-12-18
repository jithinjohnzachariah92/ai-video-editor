/**
 * Can this project's video be uploaded now? One answer for the studio's button and for the uploader,
 * so they can never disagree. An upload needs, for the latest final render:
 *   YouTube connected · the render approved (gate "publish") · a package written for that render,
 *   approved as it is now (gate "package") · the toolkit able to build the upload (limits, links) ·
 *   not already on YouTube · no upload already running.
 */
import { stat } from "node:fs/promises";

import type { StudioDb } from "@/server/db/client";
import { approvedSubject } from "@/server/publishing/publishApproval";
import { stageOf } from "@/server/workspace/projectStages";
import type { ProjectOverview } from "@/server/workspace/projects";
import { finalMetadata, readPackage, type FinalMetadata, type ToolkitRunner, runToolkit } from "@/server/youtube/packageFiles";
import { doneUploadFor, latestUpload, youtubeLinks, type UploadRow } from "@/server/youtube/uploadStore";

export interface Readiness {
  connected: boolean;
  runId: string | null;
  filePath: string | null;
  renderApproved: boolean;
  packageExists: boolean;
  packageForThisRender: boolean;
  packageApproved: boolean;
  /** "<run id>:<package hash>": what approving the package now would approve. */
  packageSubject: string | null;
  problems: string[];
  metadata: FinalMetadata | null;
  done: UploadRow | null;
  inProgress: UploadRow | null;
  /** Why it can't upload yet, in plain words; empty = ready. */
  blockers: string[];
}

export interface ReadinessDeps {
  db: StudioDb;
  connected: boolean;
  allProjects: string[];
  run?: ToolkitRunner;
}

export const checkReadiness = async (project: ProjectOverview, deps: ReadinessDeps): Promise<Readiness> => {
  const { db } = deps;
  const runId = project.lastRender?.runId ?? null;
  const filePath = project.lastRender?.outputPath ?? null;
  const stage = stageOf(project, approvedSubject(db, project.name, "publish"));
  const pkg = readPackage(project.name);
  const packageSubject = runId && pkg ? `${runId}:${pkg.hash}` : null;
  const done = runId ? doneUploadFor(db, project.name, runId) ?? null : null;
  const latest = latestUpload(db, project.name);
  const inProgress = latest?.status === "uploading" ? latest : null;

  let problems: string[] = [];
  let metadata: FinalMetadata | null = null;
  // only a package written for this render is built: an older one would mix its text with this render's chapters
  if (pkg && runId && pkg.data.for_render === runId) {
    const built = await finalMetadata(project.name, youtubeLinks(db, deps.allProjects), deps.run ?? runToolkit);
    if (built.ok) metadata = built.metadata;
    else problems = built.problems;
  }
  const fileExists = filePath ? await stat(filePath).then(() => true, () => false) : false;

  const result: Readiness = {
    connected: deps.connected, runId, filePath, renderApproved: stage.stage === "ready",
    packageExists: Boolean(pkg), packageForThisRender: Boolean(pkg && runId && pkg.data.for_render === runId),
    packageApproved: Boolean(packageSubject && approvedSubject(db, project.name, "package") === packageSubject),
    packageSubject, problems, metadata, done, inProgress, blockers: [],
  };
  const blockers = result.blockers;
  if (done) blockers.push("This render is already on YouTube.");
  if (inProgress) blockers.push("An upload is already running.");
  if (!deps.connected) blockers.push("Connect YouTube first (YouTube account page).");
  if (!runId) blockers.push("There's no final render yet.");
  else if (!fileExists) blockers.push("The final render's file is missing from export/.");
  if (runId && !result.renderApproved) blockers.push("Approve the final render for YouTube first.");
  if (!pkg) blockers.push("There's no package yet: ask the agent to prepare one.");
  else if (!result.packageForThisRender) blockers.push("The package was written for an older render: ask the agent to update it.");
  if (problems.length) blockers.push(...problems);
  if (pkg && result.packageForThisRender && !result.packageApproved && !problems.length) blockers.push("Approve the package.");
  return result;
};
