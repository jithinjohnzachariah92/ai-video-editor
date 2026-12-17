import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { openDatabase } from "@/server/db/client";
import { agentTurns } from "@/server/db/schema";
import { ensureConversationOwner } from "@/server/agent/sessionStore";
import { currentPlanWindow, videoUsage } from "@/server/agent/usageReport";

describe("usage per video", () => {
  let db: ReturnType<typeof openDatabase>;
  beforeEach(() => {
    db = openDatabase(join(mkdtempSync(join(tmpdir(), "studio-")), "studio.db"));
  });

  const turn = (project: string, o: Partial<typeof agentTurns.$inferInsert>) =>
    db.insert(agentTurns).values({ projectId: ensureConversationOwner(db, project), prompt: "p", status: "done", ...o }).run();

  it("adds up a long video and its shorts; interrupted turns count but add no time", () => {
    turn("lights", { startedAt: "2026-12-06T10:00:00Z", endedAt: "2026-12-06T10:30:00Z", inputTokens: 100, outputTokens: 20, cacheReadTokens: 900, cacheWriteTokens: 50, costUsd: 1.25 });
    turn("lights", { status: "interrupted", startedAt: "2026-12-06T11:00:00Z", endedAt: "2026-12-06T21:00:00Z" });
    turn("lights__bond", { scope: "youtube", startedAt: "2026-12-06T12:00:00Z", endedAt: "2026-12-06T12:15:00Z", inputTokens: 10, outputTokens: 5, cacheReadTokens: 100, cacheWriteTokens: 0, costUsd: 0.25 });
    turn("lights__bond", { status: "failed", startedAt: "2026-12-06T13:00:00Z", endedAt: "2026-12-06T13:01:00Z", limitHit: true });
    turn("other", { startedAt: "2026-12-06T12:00:00Z", endedAt: "2026-12-06T14:00:00Z", costUsd: 9 });

    expect(videoUsage(db, ["lights", "lights__bond"])).toEqual({
      turns: 4, measuredTurns: 2, agentMinutes: 46, inputTokens: 110, outputTokens: 25,
      cacheReadTokens: 1000, cacheWriteTokens: 50, costUsd: 1.5, limitHits: 1,
    });
    expect(videoUsage(db, []).turns).toBe(0);
  });

  it("reports the latest plan-window reading until the window resets", () => {
    turn("lights", { planWindow: "five_hour", planWindowPercent: 40, planWindowResetsAt: "2026-12-06T15:00:00.000Z" });
    turn("lights", { planWindow: "five_hour", planWindowPercent: 62, planWindowResetsAt: "2026-12-06T15:00:00.000Z" });
    expect(currentPlanWindow(db, new Date("2026-12-06T14:00:00Z")))
      .toEqual({ window: "five_hour", percent: 62, threshold: null, resetsAt: "2026-12-06T15:00:00.000Z", status: "allowed" });
    expect(currentPlanWindow(db, new Date("2026-12-06T15:30:00Z"))).toBeNull();
  });

  it("uses the stored status and threshold when the SDK sent no percentage", () => {
    turn("lights", { planWindow: "seven_day", planWindowStatus: "allowed_warning", planWindowThreshold: 75, planWindowResetsAt: "2026-12-20T00:00:00.000Z" });
    expect(currentPlanWindow(db, new Date("2026-12-17T12:00:00Z")))
      .toEqual({ window: "seven_day", percent: null, threshold: 75, resetsAt: "2026-12-20T00:00:00.000Z", status: "allowed_warning" });
  });
});
