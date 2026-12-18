/**
 * Which permission requests in a conversation still need the creator's answer, decided per request:
 * the agent is busy, the request has no `approval_resolved`, and no `user` event came after it.
 *
 * The server settles every request a query leaves open (approvals.cancelApprovals emits
 * `approval_resolved`), so a resolved-or-not check is normally enough. The `user` boundary covers the one
 * case it can't: the studio quitting mid-turn, after which every new turn (the creator's message or the
 * studio's Resume) starts with a `user` event. A `turn_done` is deliberately NOT a boundary: the SDK can
 * report a result while a background task's request is still waiting on the creator.
 * Pure, so the console and its tests agree.
 */
import type { AgentUiEvent } from "@/server/agent/agentEvents";

export type ApprovalRequest = Extract<AgentUiEvent, { kind: "approval_request" }>;

export const pendingApprovals = (events: AgentUiEvent[], busy: boolean): ApprovalRequest[] => {
  if (!busy) return [];
  const answered = new Set(events.flatMap((e) => (e.kind === "approval_resolved" ? [e.id] : [])));
  const lastBoundary = events.findLastIndex((e) => e.kind === "user");
  return events
    .slice(lastBoundary + 1)
    .filter((e): e is ApprovalRequest => e.kind === "approval_request" && !answered.has(e.id));
};
