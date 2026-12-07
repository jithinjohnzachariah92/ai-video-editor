import { agentRunner, limitResumer } from "@/server/agent/agentRunner";
import { conversationOf, errorResponse, json, type ProjectParams } from "@/server/http";

export const dynamic = "force-dynamic";

/** Stop the agent's current turn, and cancel a continuation scheduled for when the plan limit resets. */
export const POST = async (request: Request, context: ProjectParams) => {
  try {
    const c = await conversationOf(request, context);
    const stopped = agentRunner().interrupt(c);
    const cancelled = limitResumer().cancel(c);
    return json({ stopped: stopped || cancelled > 0, cancelledContinuations: cancelled });
  } catch (error) {
    return errorResponse(error);
  }
};
