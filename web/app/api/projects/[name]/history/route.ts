import { agentRunner } from "@/server/agent/agentRunner";
import { readConversation } from "@/server/agent/conversationLog";
import { latestTurn } from "@/server/agent/turnStore";
import { getDb } from "@/server/db/client";
import { conversationOf, errorResponse, json, type ProjectParams } from "@/server/http";

export const dynamic = "force-dynamic";

/** The conversation so far, whether the agent is working now, and a turn cut off by a restart (Resume). */
export const GET = async (request: Request, context: ProjectParams) => {
  try {
    const c = await conversationOf(request, context);
    const runner = agentRunner();
    const turn = latestTurn(getDb(), c);
    return json({
      events: readConversation(c),
      busy: runner.isBusy(c),
      interruptedTurn: turn?.status === "interrupted" && !runner.isBusy(c) ? { startedAt: turn.startedAt, endedAt: turn.endedAt } : null,
    });
  } catch (error) {
    return errorResponse(error);
  }
};
