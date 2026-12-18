import { describe, expect, it } from "vitest";

import { pendingApprovals } from "@/lib/pendingApprovals";
import type { AgentUiEvent } from "@/server/agent/agentEvents";

const at = "2026-12-18T10:00:00Z";
const ask = (id: string): AgentUiEvent => ({ kind: "approval_request", at, id, toolName: "Bash", summary: `step ${id}`, detail: "ls" });

describe("pending approvals", () => {
  it("are the unanswered requests of a running turn, in order", () => {
    const events: AgentUiEvent[] = [ask("a"), { kind: "approval_resolved", at, id: "a", behavior: "allow" }, ask("b"), ask("c")];
    expect(pendingApprovals(events, true).map((e) => e.id)).toEqual(["b", "c"]);
  });

  it("are none once the agent is idle: an unanswered request from an ended turn can't be answered", () => {
    expect(pendingApprovals([ask("a")], false)).toEqual([]);
  });

  it("belong to the current turn: a request left open by a turn before the studio quit never comes back", () => {
    // cut off by a restart (no approval_resolved, no turn_done), then resumed: Resume starts a new turn
    const resumed: AgentUiEvent[] = [{ kind: "user", at, text: "make it" }, ask("lost"), { kind: "user", at, text: "Resume", source: "studio" }];
    expect(pendingApprovals(resumed, true)).toEqual([]);
  });

  it("stay live across a result: a background task's request can still be waiting", () => {
    const events: AgentUiEvent[] = [{ kind: "user", at, text: "render it" }, ask("x"), { kind: "turn_done", at, ok: true, seconds: 40, turns: 3 }];
    expect(pendingApprovals(events, true).map((e) => e.id)).toEqual(["x"]);
  });

  it("stay live for a background task that asks after the turn's result", () => {
    const events: AgentUiEvent[] = [
      { kind: "user", at, text: "render it" }, { kind: "turn_done", at, ok: true, seconds: 40, turns: 3 }, ask("x"),
    ];
    expect(pendingApprovals(events, true).map((e) => e.id)).toEqual(["x"]);
  });

  it("ignore everything that isn't a request", () => {
    expect(pendingApprovals([{ kind: "user", at, text: "hi" }], true)).toEqual([]);
  });
});
