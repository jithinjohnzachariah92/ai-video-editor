import { agentRunner } from "@/server/agent/agentRunner";
import { conversationOf, errorResponse, json, type ProjectParams } from "@/server/http";

export const dynamic = "force-dynamic";

/** Stop the agent's current turn. */
export const POST = async (request: Request, context: ProjectParams) => {
  try {
    return json({ stopped: agentRunner().interrupt(await conversationOf(request, context)) });
  } catch (error) {
    return errorResponse(error);
  }
};
