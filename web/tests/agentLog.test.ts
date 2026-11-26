import { describe, expect, it } from "vitest";

import { agentLogLine } from "@/server/agent/agentLog";

const at = "2026-11-26T22:00:00Z";

describe("agent log lines", () => {
  it("describes each step in one line", () => {
    expect(agentLogLine("reel", { at, kind: "user", text: "make a\n reel" })).toBe("[agent reel] you: make a reel");
    expect(agentLogLine("reel", { at, kind: "tool_call", id: "t", name: "Bash", summary: "bin/ave render reel" }))
      .toBe("[agent reel] → Bash: bin/ave render reel");
    expect(agentLogLine("reel", { at, kind: "approval_request", id: "a", toolName: "Write", summary: "storyboard.json", detail: "" }))
      .toContain("waiting for your approval");
    expect(agentLogLine("reel", { at, kind: "turn_done", ok: true, seconds: 78.4, turns: 6 })).toBe("[agent reel] ✓ done in 78 s (6 turns)");
    expect(agentLogLine("reel", { at, kind: "turn_done", ok: false, seconds: 0, turns: 0, error: "Stopped." })).toBe("[agent reel] ■ Stopped.");
  });

  it("skips UI-only events and successful tool output", () => {
    expect(agentLogLine("reel", { at, kind: "status", busy: true })).toBeNull();
    expect(agentLogLine("reel", { at, kind: "tool_result", id: "t", ok: true, preview: "185 clips" })).toBeNull();
    expect(agentLogLine("reel", { at, kind: "tool_result", id: "t", ok: false, preview: "boom" })).toContain("✗ tool failed: boom");
  });

  it("keeps long text to one short line", () => {
    const line = agentLogLine("reel", { at, kind: "assistant_text", text: "x".repeat(500) })!;
    expect(line.length).toBeLessThan(140);
    expect(line.endsWith("…")).toBe(true);
  });
});
