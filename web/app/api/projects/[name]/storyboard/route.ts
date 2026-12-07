import { agentRunner } from "@/server/agent/agentRunner";
import { editConversation } from "@/server/agent/conversations";
import { errorResponse, json, projectName, readJson, type ProjectParams } from "@/server/http";
import { applyHandEdit, loadStoryboardView, type HandEdit } from "@/server/workspace/storyboardEditor";

export const dynamic = "force-dynamic";

/** GET: the storyboard with a picture per shot (made or reused by the toolkit). */
export const GET = async (_request: Request, context: ProjectParams) => {
  try {
    return json(await loadStoryboardView(await projectName(context)));
  } catch (error) {
    return errorResponse(error);
  }
};

/** POST { edit }: one hand edit, through `bin/ave storyboard`. Refused while the agent works on the project. */
export const POST = async (request: Request, context: ProjectParams) => {
  try {
    const name = await projectName(context);
    if (agentRunner().isBusy(editConversation(name))) {
      return json({ error: "The agent is working on this project: wait for it to finish (or stop it) before editing by hand." }, 409);
    }
    const { edit } = await readJson<{ edit: HandEdit }>(request);
    if (!edit || typeof edit !== "object") return json({ error: "missing edit" }, 400);
    const problems = await applyHandEdit(name, edit);
    if (problems.length) return json({ error: problems.join("; ") }, 422);
    return json(await loadStoryboardView(name));
  } catch (error) {
    return errorResponse(error);
  }
};
