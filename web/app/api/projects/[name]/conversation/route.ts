import { agentRunner } from "@/server/agent/agentRunner";
import { forgetSessions } from "@/server/agent/sessionStore";
import { getDb } from "@/server/db/client";
import { conversationOf, errorResponse, json, type ProjectParams } from "@/server/http";

export const dynamic = "force-dynamic";

/** Start a fresh agent conversation for this project (history on screen is kept). */
export const DELETE = async (request: Request, context: ProjectParams) => {
  try {
    const c = await conversationOf(request, context);
    if (agentRunner().isBusy(c)) return json({ error: "Stop the agent before starting a new conversation." }, 409);
    forgetSessions(getDb(), c);
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
};
