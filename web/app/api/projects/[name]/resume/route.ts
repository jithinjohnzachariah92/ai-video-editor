import { AgentBusyError, agentRunner } from "@/server/agent/agentRunner";
import { latestTurn, resumePrompt } from "@/server/agent/turnStore";
import { getDb } from "@/server/db/client";
import { conversationKey } from "@/server/agent/conversations";
import { conversationOf, errorResponse, json, type ProjectParams } from "@/server/http";
import { logger } from "@/server/logging/logger";

export const dynamic = "force-dynamic";

/** Continue the agent turn that was cut off when the studio stopped (the session resumes with context). */
export const POST = async (request: Request, context: ProjectParams) => {
  try {
    const c = await conversationOf(request, context);
    const turn = latestTurn(getDb(), c);
    if (turn?.status !== "interrupted") return json({ error: "There's no interrupted turn to resume." }, 409);
    const runner = agentRunner();
    if (runner.isBusy(c)) return json({ error: new AgentBusyError(c).message }, 409);
    void runner.sendMessage(c, resumePrompt(turn), { source: "studio" })
      .catch((error) => logger.error(`agent ${conversationKey(c)}`, "resume failed", error));
    return json({ accepted: true }, 202);
  } catch (error) {
    return errorResponse(error);
  }
};
