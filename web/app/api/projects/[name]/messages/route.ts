import { AgentBusyError, agentRunner } from "@/server/agent/agentRunner";
import { logger } from "@/server/logging/logger";
import { conversationKey } from "@/server/agent/conversations";
import { conversationOf, errorResponse, json, readJson, type ProjectParams } from "@/server/http";

export const dynamic = "force-dynamic";

/** Send the agent a message: { text } (?scope=youtube for the YouTube chat). Returns immediately; progress arrives on the stream. */
export const POST = async (request: Request, context: ProjectParams) => {
  try {
    const c = await conversationOf(request, context);
    const text = String((await readJson<{ text: string }>(request)).text ?? "").trim();
    if (!text) return json({ error: "Write a message first." }, 400);
    const runner = agentRunner();
    if (runner.isBusy(c)) return json({ error: new AgentBusyError(c).message }, 409);
    void runner.sendMessage(c, text).catch((error) => logger.error(`agent ${conversationKey(c)}`, "turn failed", error));
    return json({ accepted: true }, 202);
  } catch (error) {
    return errorResponse(error);
  }
};
