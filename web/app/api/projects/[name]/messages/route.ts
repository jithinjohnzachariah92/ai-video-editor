import { AgentBusyError, agentRunner } from "@/server/agent/agentRunner";
import { logger } from "@/server/logging/logger";
import { errorResponse, json, conversationName, readJson, type ProjectParams } from "@/server/http";

export const dynamic = "force-dynamic";

/** Send the agent a message: { text }. Returns immediately; progress arrives on the stream. */
export const POST = async (request: Request, context: ProjectParams) => {
  try {
    const name = await conversationName(context);
    const text = String((await readJson<{ text: string }>(request)).text ?? "").trim();
    if (!text) return json({ error: "Write a message first." }, 400);
    const runner = agentRunner();
    if (runner.isBusy(name)) return json({ error: new AgentBusyError(name).message }, 409);
    void runner.sendMessage(name, text).catch((error) => logger.error(`agent ${name}`, "turn failed", error));
    return json({ accepted: true }, 202);
  } catch (error) {
    return errorResponse(error);
  }
};
