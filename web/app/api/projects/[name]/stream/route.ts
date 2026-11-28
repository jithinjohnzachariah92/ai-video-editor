import { now, type AgentUiEvent } from "@/server/agent/agentEvents";
import { agentRunner, waitingScopes } from "@/server/agent/agentRunner";
import { conversationKey, projectChannel } from "@/server/agent/conversations";
import { subscribe } from "@/server/agent/eventBus";
import { currentRun, watchProject } from "@/server/events/projectWatcher";
import { conversationOf, errorResponse, type ProjectParams } from "@/server/http";

export const dynamic = "force-dynamic";

const PING_MS = 15_000;

/** Events about the project itself, which every scope's page hears (they're published on the project's channel). */
const PROJECT_EVENTS = new Set<AgentUiEvent["kind"]>(["changed", "run", "attention", "upload"]);

/**
 * Server-sent events for one project (or the Ideas space): agent events, toolkit run events and
 * `changed` (files the page shows changed), live.
 * History is loaded separately (GET .../history), so the stream only carries what happens next.
 */
export const GET = async (request: Request, context: ProjectParams) => {
  let c: Awaited<ReturnType<typeof conversationOf>>;
  try {
    c = await conversationOf(request, context);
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
      const key = conversationKey(c);
      const own = subscribe(key, send);
      // another scope's page also hears the project's own events (files, runs, uploads, who's waiting)
      const shared = key === projectChannel(c.owner)
        ? null
        : subscribe(projectChannel(c.owner), (event) => PROJECT_EVENTS.has(event.kind) && send(event), { passive: true });
      void watchProject(c.owner);
      // the page's starting point: busy, what the agent is doing, and the newest run (even one started earlier)
      send({ at: now(), kind: "status", busy: agentRunner().isBusy(c) });
      send({ at: now(), kind: "activity", activity: agentRunner().activityOf(c) });
      send({ at: now(), kind: "attention", waiting: waitingScopes(c.owner) });
      void currentRun(c.owner).then((summary) => send({ at: now(), kind: "run", summary }), () => {});
      const ping = setInterval(() => write(": ping\n\n"), PING_MS);
      cleanup = () => {
        clearInterval(ping);
        own.unsubscribe();
        shared?.unsubscribe();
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
