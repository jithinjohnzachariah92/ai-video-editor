import type { ModelUsage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";

import { parseLimitError, parseSessionTotals, planWindowFrom, sessionTotalsOf, turnUsage } from "@/server/agent/turnUsage";

const model = (o: Partial<ModelUsage>): ModelUsage => ({
  inputTokens: 0, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0,
  webSearchRequests: 0, costUSD: 0, contextWindow: 200_000, ...o,
}) as ModelUsage;

describe("turn usage", () => {
  it("sums every model's running totals (main model, helpers, subagents)", () => {
    expect(sessionTotalsOf({
      "claude-opus-5-5": model({ inputTokens: 100, outputTokens: 50, cacheReadInputTokens: 1000, cacheCreationInputTokens: 200, costUSD: 1.5 }),
      "claude-haiku-5-5": model({ inputTokens: 10, outputTokens: 5, costUSD: 0.01 }),
    })).toEqual({ inputTokens: 110, outputTokens: 55, cacheReadTokens: 1000, cacheWriteTokens: 200, costUsd: 1.51 });
    expect(sessionTotalsOf({})).toBeNull();
    expect(sessionTotalsOf(undefined)).toBeNull();
  });

  it("a turn's usage is its session totals minus the previous turn's", () => {
    const before = { inputTokens: 100, outputTokens: 50, cacheReadTokens: 1000, cacheWriteTokens: 200, costUsd: 1.5 };
    const after = { inputTokens: 160, outputTokens: 90, cacheReadTokens: 3000, cacheWriteTokens: 260, costUsd: 2.25 };
    expect(turnUsage(after, before)).toEqual({ inputTokens: 60, outputTokens: 40, cacheReadTokens: 2000, cacheWriteTokens: 60, costUsd: 0.75 });
    expect(turnUsage(after, null)).toEqual(after);
  });

  it("treats a drop in any total as a restarted count (a /clear): the totals are the turn's own", () => {
    const before = { inputTokens: 500, outputTokens: 50, cacheReadTokens: 1000, cacheWriteTokens: 200, costUsd: 1.5 };
    const after = { inputTokens: 40, outputTokens: 60, cacheReadTokens: 1200, cacheWriteTokens: 210, costUsd: 1.6 };
    expect(turnUsage(after, before)).toEqual(after);
  });

  it("reads stored totals back, rejecting anything malformed", () => {
    const t = { inputTokens: 1, outputTokens: 2, cacheReadTokens: 3, cacheWriteTokens: 4, costUsd: 0.5 };
    expect(parseSessionTotals(t)).toEqual(t);
    expect(parseSessionTotals({ inputTokens: "1" })).toBeNull();
    expect(parseSessionTotals(null)).toBeNull();
  });

  it("reads a rate-limit event: utilization is a fraction, the reset time epoch seconds", () => {
    expect(planWindowFrom({ status: "allowed_warning", rateLimitType: "five_hour", utilization: 0.8234, resetsAt: 1796584800 }))
      .toEqual({ window: "five_hour", status: "allowed_warning", percent: 82.3, threshold: null, resetsAt: "2026-12-06T19:20:00.000Z" });
    // what actually arrives: no utilization, a status and the threshold it passed
    expect(planWindowFrom({ status: "allowed_warning", rateLimitType: "seven_day", surpassedThreshold: 0.75 }))
      .toEqual({ window: "seven_day", status: "allowed_warning", percent: null, threshold: 75, resetsAt: null });
    expect(planWindowFrom({ status: "allowed" })).toEqual({ window: "five_hour", status: "allowed", percent: null, threshold: null, resetsAt: null });
  });

  it("recognises the plan-limit error and works out when it resets, in the zone it names", () => {
    const at = new Date("2026-12-03T16:05:00Z"); // 16:05 in London (GMT in December)
    expect(parseLimitError("Claude Code returned an error result: You've hit your 5-hour limit · resets 7:20pm (Europe/London)", at))
      .toEqual({ window: "5-hour", resetsAt: "2026-12-03T19:20:00.000Z" });
    // a reset time earlier in the day than now means tomorrow
    expect(parseLimitError("You've hit your 5-hour limit · resets 3:30am (Europe/London)", at))
      .toEqual({ window: "5-hour", resetsAt: "2026-12-04T03:30:00.000Z" });
    // summer time is applied from the zone, not assumed
    expect(parseLimitError("You've hit your 5-hour limit · resets 8:50pm (Europe/London)", new Date("2026-07-01T12:00:00Z"))?.resetsAt)
      .toBe("2026-07-01T19:50:00.000Z");
    expect(parseLimitError("You've hit your weekly limit", at)).toEqual({ window: "weekly", resetsAt: null });
    expect(parseLimitError("fetch failed", at)).toBeNull();
  });
});
