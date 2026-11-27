import { getDb } from "@/server/db/client";
import { errorResponse, json, projectName, readJson, type ProjectParams } from "@/server/http";
import { approveForPublishing, approvedRunId, withdrawApproval } from "@/server/publishing/publishApproval";
import { stageOf } from "@/server/workspace/projectStages";
import { loadProject } from "@/server/workspace/projects";

export const dynamic = "force-dynamic";

/** Approve the project's latest final render for YouTube: { runId } (must be that render, checked and 4K). */
export const POST = async (request: Request, context: ProjectParams) => {
  try {
    const name = await projectName(context);
    const { runId } = await readJson<{ runId: string }>(request);
    const project = await loadProject(name);
    if (!project) return json({ error: "No such project." }, 404);
    const db = getDb();
    const stage = stageOf(project, approvedRunId(db, name));
    if (!runId || !stage.canApprove || project.lastRender?.runId !== runId) {
      return json({ error: "Only the latest final 4K render, unchanged since rendering, can be approved." }, 409);
    }
    approveForPublishing(db, name, runId);
    return json({ approved: runId });
  } catch (error) {
    return errorResponse(error);
  }
};

/** Withdraw the approval: { runId }. */
export const DELETE = async (request: Request, context: ProjectParams) => {
  try {
    const name = await projectName(context);
    const { runId } = await readJson<{ runId: string }>(request);
    const db = getDb();
    if (!runId || approvedRunId(db, name) !== runId) return json({ error: "That render isn't approved." }, 409);
    withdrawApproval(db, name, runId);
    return json({ withdrawn: runId });
  } catch (error) {
    return errorResponse(error);
  }
};
