import { agentRunner } from "@/server/agent/agentRunner";
import { readConversation } from "@/server/agent/conversationLog";
import { errorResponse, json, conversationName, type ProjectParams } from "@/server/http";

export const dynamic = "force-dynamic";

/** The project's conversation so far, and whether the agent is working right now. */
export const GET = async (_request: Request, context: ProjectParams) => {
  try {
    const name = await conversationName(context);
    return json({ events: readConversation(name), busy: agentRunner().isBusy(name) });
  } catch (error) {
    return errorResponse(error);
  }
};
