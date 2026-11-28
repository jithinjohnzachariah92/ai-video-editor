import { agentRunner } from "@/server/agent/agentRunner";
import { getDb } from "@/server/db/client";
import { applyStorageAction, type StorageAction } from "@/server/storage/projectStorage";
import { errorResponse, json, projectName, readJson, type ProjectParams } from "@/server/http";

export const dynamic = "force-dynamic";

const ACTIONS: StorageAction[] = ["clear", "archive", "unarchive"];

/** { action: "clear" | "archive" | "unarchive" } for one project's working files. */
export const POST = async (request: Request, context: ProjectParams) => {
  try {
    const name = await projectName(context);
    const action = (await readJson<{ action: StorageAction }>(request)).action;
    if (!action || !ACTIONS.includes(action)) return json({ error: `action must be one of ${ACTIONS.join(", ")}` }, 400);
    if (action !== "unarchive" && agentRunner().isProjectBusy(name)) {
      return json({ error: "The agent is working on this project; stop it before clearing its files." }, 409);
    }
    return json(await applyStorageAction(getDb(), name, action));
  } catch (error) {
    return errorResponse(error);
  }
};
