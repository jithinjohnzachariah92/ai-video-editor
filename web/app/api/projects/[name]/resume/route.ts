import { AgentBusyError, agentRunner } from "@/server/agent/agentRunner";
import { latestTurn, resumePrompt } from "@/server/agent/turnStore";
import { getDb } from "@/server/db/client";
import { conversationName, errorResponse, json, type ProjectParams } from "@/server/http";
import { logger } from "@/server/logging/logger";

export const dynamic = "force-dynamic";

/** Continue the agent turn that was cut off when the studio stopped (the session resumes with context). */
export const POST = async (_request: Request, context: ProjectParams) => {
  try {
    const name = await conversationName(context);
    const turn = latestTurn(getDb(), name);
    if (turn?.status !== "interrupted") return json({ error: "There's no interrupted turn to resume." }, 409);
    const runner = agentRunner();
    if (runner.isBusy(name)) return json({ error: new AgentBusyError(name).message }, 409);
    void runner.sendMessage(name, resumePrompt(turn), { source: "studio" })
      .catch((error) => logger.error(`agent ${name}`, "resume failed", error));
    return json({ accepted: true }, 202);
  } catch (error) {
    return errorResponse(error);
  }
};
