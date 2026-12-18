/**
 * One readable log line per agent step, so the studio's log says what the agent is doing.
 */
import type { AgentUiEvent } from "@/server/agent/agentEvents";
import { logger } from "@/server/logging/logger";

const short = (text: string, max = 110) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};

export const agentLogLine = (event: AgentUiEvent): string | null => {
  switch (event.kind) {
    case "user": return `you: ${short(event.text)}`;
    case "session": return `session ${event.sessionId.slice(0, 8)} · ${event.model} · credential ${event.credential}`;
    case "assistant_text": return `says: ${short(event.text)}`;
    case "tool_call": return `→ ${event.name}: ${short(event.summary)}`;
    case "tool_result": return event.ok ? null : `✗ tool failed: ${short(event.preview)}`;
    case "approval_request": return `⏸ waiting for your approval in the browser: ${event.toolName} ${short(event.summary, 80)}`;
    case "approval_resolved": return `${event.behavior === "allow" ? "allowed" : "denied"}${event.by === "ended" ? " (run ended)" : ""}`;
    case "turn_done":
      return event.ok ? `✓ done in ${Math.round(event.seconds)} s (${event.turns} turns)` : `■ ${event.error ?? "stopped"}`;
    case "error": return `✗ ${short(event.message, 200)}`;
    default: return null;               // status and toolkit run events are UI-only
  }
};

export const logAgentEvent = (project: string, event: AgentUiEvent): void => {
  const line = agentLogLine(event);
  if (!line) return;
  if (event.kind === "error" || (event.kind === "tool_result" && !event.ok)) logger.warn(`agent ${project}`, line);
  else logger.info(`agent ${project}`, line);
};
