import { agentRunner } from "@/server/agent/agentRunner";
import { errorResponse, json, conversationName, type ProjectParams } from "@/server/http";

export const dynamic = "force-dynamic";

/** Stop the agent's current turn. */
export const POST = async (_request: Request, context: ProjectParams) => {
  try {
    return json({ stopped: agentRunner().interrupt(await conversationName(context)) });
  } catch (error) {
    return errorResponse(error);
  }
};
