/**
 * One readable terminal line per agent step, so the studio's log (shown by bin/start-agent and saved
 * in _working/_shared/logs/studio-server.log) says what the agent is doing, not just web requests.
 */
import type { AgentUiEvent } from "@/server/agent/agentEvents";

const short = (text: string, max = 110) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};

export const agentLogLine = (project: string, event: AgentUiEvent): string | null => {
  const tag = `[agent ${project}]`;
  switch (event.kind) {
    case "user": return `${tag} you: ${short(event.text)}`;
    case "session": return `${tag} session ${event.sessionId.slice(0, 8)} · ${event.model} · credential ${event.credential}`;
    case "assistant_text": return `${tag} says: ${short(event.text)}`;
    case "tool_call": return `${tag} → ${event.name}: ${short(event.summary)}`;
    case "tool_result": return event.ok ? null : `${tag} ✗ tool failed: ${short(event.preview)}`;
    case "approval_request": return `${tag} ⏸ waiting for your approval in the browser: ${event.toolName} ${short(event.summary, 80)}`;
    case "approval_resolved": return `${tag} ${event.behavior === "allow" ? "allowed" : "denied"}`;
    case "turn_done":
      return event.ok ? `${tag} ✓ done in ${Math.round(event.seconds)} s (${event.turns} turns)` : `${tag} ■ ${event.error ?? "stopped"}`;
    case "error": return `${tag} ✗ ${short(event.message, 200)}`;
    default: return null;               // status and toolkit run events are UI-only
  }
};

export const logAgentEvent = (project: string, event: AgentUiEvent): void => {
  const line = agentLogLine(project, event);
  if (line) console.log(line);
};
