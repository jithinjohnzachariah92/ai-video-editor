import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";

import { isSubscriptionCredential, summarizeToolInput, toUiEvents } from "@/server/agent/agentEvents";

describe("summarizeToolInput", () => {
  it("describes common tools in one line", () => {
    expect(summarizeToolInput("Bash", { command: "bin/ave render reel", description: "Render the reel" })).toBe("Render the reel: bin/ave render reel");
    expect(summarizeToolInput("Edit", { file_path: "/m/projects/reel/storyboard.json" })).toBe("/m/projects/reel/storyboard.json");
    expect(summarizeToolInput("Custom", { a: 1 })).toBe('{"a":1}');
  });
});

describe("toUiEvents", () => {
  it("ignores sub-agent messages and unknown types", () => {
    expect(toUiEvents({ type: "assistant", parent_tool_use_id: "x", message: { content: [{ type: "text", text: "hi" }] } } as unknown as SDKMessage)).toEqual([]);
    expect(toUiEvents({ type: "rate_limit_event" } as unknown as SDKMessage)).toEqual([]);
  });

  it("marks failed results", () => {
    const [e] = toUiEvents({ type: "result", subtype: "error_max_turns", is_error: true, duration_ms: 1000, num_turns: 9 } as unknown as SDKMessage, "t");
    expect(e).toEqual({ at: "t", kind: "turn_done", ok: false, seconds: 1, turns: 9, error: "error max turns" });
  });
});

describe("isSubscriptionCredential", () => {
  it("accepts the claude.ai login and rejects API keys", () => {
    expect(isSubscriptionCredential("oauth")).toBe(true);
    expect(isSubscriptionCredential("none")).toBe(true);
    expect(isSubscriptionCredential("ANTHROPIC_API_KEY")).toBe(false);
    expect(isSubscriptionCredential("apiKeyHelper")).toBe(false);
    expect(isSubscriptionCredential("/login managed key")).toBe(false);
  });
});
