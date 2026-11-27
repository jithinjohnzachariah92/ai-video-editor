import { agentRunner } from "@/server/agent/agentRunner";
import { readConversation } from "@/server/agent/conversationLog";
import { latestTurn } from "@/server/agent/turnStore";
import { getDb } from "@/server/db/client";
import { errorResponse, json, conversationName, type ProjectParams } from "@/server/http";

export const dynamic = "force-dynamic";

/** The conversation so far, whether the agent is working now, and a turn cut off by a restart (Resume). */
export const GET = async (_request: Request, context: ProjectParams) => {
  try {
    const name = await conversationName(context);
    const runner = agentRunner();
    const turn = latestTurn(getDb(), name);
    return json({
      events: readConversation(name),
      busy: runner.isBusy(name),
      interruptedTurn: turn?.status === "interrupted" && !runner.isBusy(name) ? { startedAt: turn.startedAt, endedAt: turn.endedAt } : null,
    });
  } catch (error) {
    return errorResponse(error);
  }
};
