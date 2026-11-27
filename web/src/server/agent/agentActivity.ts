/**
 * The agent's current activity per conversation, derived from the events it produces, so the page
 * can always say what is happening ("Running Bash: render… 2:13", "Waiting for your approval").
 * One place decides it (here); the stream sends it with a server-computed elapsed time.
 */
import type { AgentActivity, AgentUiEvent } from "@/server/agent/agentEvents";

interface Current {
  phase: AgentActivity["phase"];
  label: string;
  since: number; // server ms
}

const short = (text: string, max = 90) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** The activity after `event`, given the current one (undefined = unchanged). Pure. */
export const nextActivity = (event: AgentUiEvent): Pick<Current, "phase" | "label"> | null | undefined => {
  switch (event.kind) {
    case "user": return { phase: "thinking", label: "Thinking" };
    case "assistant_text": return { phase: "thinking", label: "Thinking" };
    case "tool_call": return { phase: "tool", label: `${event.name}: ${short(event.summary)}` };
    case "approval_request": return { phase: "approval", label: `Waiting for your approval: ${event.toolName}` };
    case "approval_resolved":
    case "tool_result": return { phase: "thinking", label: "Thinking" };
    // the turn answered, but the agent's process is still waiting on something it started
    case "turn_done": return { phase: "background", label: "Waiting for a background task to finish" };
    default: return undefined;
  }
};

export const createActivityTracker = (publish: (key: string, activity: AgentActivity | null) => void, clock = Date.now) => {
  const current = new Map<string, Current>();

  const snapshot = (key: string): AgentActivity | null => {
    const c = current.get(key);
    return c ? { phase: c.phase, label: c.label, elapsedSeconds: Math.max(0, Math.round((clock() - c.since) / 1000)) } : null;
  };

  const set = (key: string, next: Pick<Current, "phase" | "label"> | null) => {
    const c = current.get(key);
    if (next && c && c.phase === next.phase && c.label === next.label) return; // same activity keeps its timer
    if (next) current.set(key, { ...next, since: clock() });
    else current.delete(key);
    publish(key, snapshot(key));
  };

  return {
    /** Update from an agent event. */
    observe: (key: string, event: AgentUiEvent) => {
      const next = nextActivity(event);
      if (next !== undefined) set(key, next);
    },
    set,
    clear: (key: string) => set(key, null),
    snapshot,
  };
};
