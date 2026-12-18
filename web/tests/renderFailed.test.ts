import { describe, expect, it } from "vitest";

import type { RunSummary } from "@/lib/runSummary";
import { renderFailedAt } from "@/server/workspace/projectStages";

const run = (extra: Partial<RunSummary>) => ({ command: "render", purpose: "final", status: "failed", startedAt: "2026-12-18T00:50:00Z",
  finishedAt: "2026-12-18T00:54:08Z", ...extra }) as RunSummary;
const rendered = (renderedAt = "2026-12-10T12:00:00Z") => ({ runId: "r1", renderedAt }) as never;

describe("render failed", () => {
  it("is the newest final render failing after the last good one", () => {
    expect(renderFailedAt({ lastFinalRenderRun: run({}), lastRender: null })).toBe("2026-12-18T00:54:08Z");
    expect(renderFailedAt({ lastFinalRenderRun: run({}), lastRender: rendered() })).toBe("2026-12-18T00:54:08Z");
    expect(renderFailedAt({ lastFinalRenderRun: run({ status: "interrupted" }), lastRender: null })).not.toBeNull();
  });

  it("isn't a stop by the creator, a success, or older than the good render", () => {
    expect(renderFailedAt({ lastFinalRenderRun: run({ status: "stopped" }), lastRender: null })).toBeNull();
    expect(renderFailedAt({ lastFinalRenderRun: run({ status: "ok" }), lastRender: null })).toBeNull();
    expect(renderFailedAt({ lastFinalRenderRun: run({ finishedAt: "2026-12-01T00:00:00Z" }), lastRender: rendered() })).toBeNull();
    expect(renderFailedAt({ lastFinalRenderRun: null, lastRender: null })).toBeNull();
  });

  it("isn't hidden by a good render with no readable time (an older manifest)", () => {
    expect(renderFailedAt({ lastFinalRenderRun: run({}), lastRender: rendered("") })).toBe("2026-12-18T00:54:08Z");
  });
});
