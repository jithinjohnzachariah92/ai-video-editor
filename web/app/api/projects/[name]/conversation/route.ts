import { agentRunner } from "@/server/agent/agentRunner";
import { forgetSessions } from "@/server/agent/sessionStore";
import { getDb } from "@/server/db/client";
import { errorResponse, json, conversationName, type ProjectParams } from "@/server/http";

export const dynamic = "force-dynamic";

/** Start a fresh agent conversation for this project (history on screen is kept). */
export const DELETE = async (_request: Request, context: ProjectParams) => {
  try {
    const name = await conversationName(context);
    if (agentRunner().isBusy(name)) return json({ error: "Stop the agent before starting a new conversation." }, 409);
    forgetSessions(getDb(), name);
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
};
