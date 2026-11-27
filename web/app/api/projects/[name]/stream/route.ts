import { now, type AgentUiEvent } from "@/server/agent/agentEvents";
import { agentRunner } from "@/server/agent/agentRunner";
import { subscribe } from "@/server/agent/eventBus";
import { currentRun, watchProject } from "@/server/events/projectWatcher";
import { errorResponse, conversationName, type ProjectParams } from "@/server/http";

export const dynamic = "force-dynamic";

const PING_MS = 15_000;

/**
 * Server-sent events for one project (or the Ideas space): agent events, toolkit run events and
 * `changed` (files the page shows changed), live.
 * History is loaded separately (GET .../history), so the stream only carries what happens next.
 */
export const GET = async (request: Request, context: ProjectParams) => {
  let name: string;
  try {
    name = await conversationName(context);
  } catch (error) {
    return errorResponse(error);
  }
  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };
      const send = (event: AgentUiEvent) => write(`data: ${JSON.stringify(event)}\n\n`);
      const { unsubscribe } = subscribe(name, send);
      void watchProject(name);
      // the page's starting point: busy, what the agent is doing, and the newest run (even one started earlier)
      send({ at: now(), kind: "status", busy: agentRunner().isBusy(name) });
      send({ at: now(), kind: "activity", activity: agentRunner().activityOf(name) });
      void currentRun(name).then((summary) => send({ at: now(), kind: "run", summary }), () => {});
      const ping = setInterval(() => write(": ping\n\n"), PING_MS);
      cleanup = () => {
        clearInterval(ping);
        unsubscribe();
      };
      request.signal.addEventListener("abort", () => {
        cleanup();
        try {
          controller.close();
        } catch {
          // already closed
        }
      });
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" },
  });
};
