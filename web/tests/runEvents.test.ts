import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { latestRun, latestRunWhere, parseRunEvents, summarizeRun } from "@/server/events/runEvents";

const line = (seq: number, type: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ ts: `2026-11-26T18:45:${String(seq).padStart(2, "0")}.000Z`, run: "r1", seq, type, ...extra });

describe("parseRunEvents", () => {
  it("skips blank, malformed and partly written lines, and orders by seq", () => {
    const text = [line(2, "stage_started", { stage: "video" }), "", "not json", line(1, "run_started"), '{"ts":"2026'].join("\n");
    expect(parseRunEvents(text).map((e) => e.seq)).toEqual([1, 2]);
  });
});

describe("summarizeRun", () => {
  it("reports a running render with progress and current stage", () => {
    const events = parseRunEvents([
      line(1, "run_started", { command: "render" }),
      line(2, "stage_started", { stage: "timeline" }),
      line(3, "stage_finished", { stage: "timeline" }),
      line(4, "timeline", { shots: 3 }),
      line(5, "stage_started", { stage: "video" }),
      line(6, "shot_finished", { index: 0, cached: true }),
    ].join("\n"));
    const summary = summarizeRun(events);
    expect(summary).toMatchObject({ status: "running", command: "render", shotsDone: 1, shotsTotal: 3, currentStage: "video" });
  });

  it("reports a finished run with outputs and duration", () => {
    const events = parseRunEvents([
      line(1, "run_started", { command: "render" }),
      line(2, "output", { kind: "video", path: "/x/export/a.mp4" }),
      line(3, "run_finished", { status: "ok", seconds: 23.1 }),
    ].join("\n"));
    expect(summarizeRun(events)).toMatchObject({ status: "ok", seconds: 23.1, currentStage: null,
      outputs: [{ kind: "video", path: "/x/export/a.mp4" }] });
  });

  it("reports a failure with its error", () => {
    const events = parseRunEvents([line(1, "run_started"), line(2, "run_failed", { error: "clip not found" })].join("\n"));
    expect(summarizeRun(events)).toMatchObject({ status: "failed", error: "clip not found" });
  });

  it("returns null for an empty run", () => {
    expect(summarizeRun([])).toBeNull();
  });
});

describe("latestRun", () => {
  it("picks the newest events file in a runs folder", async () => {
    const dir = mkdtempSync(join(tmpdir(), "runs-"));
    writeFileSync(join(dir, "20261126T100000Z-aaaa.events.jsonl"), line(1, "run_started", { command: "scan" }));
    writeFileSync(join(dir, "20261126T110000Z-bbbb.events.jsonl"), line(1, "run_started", { command: "render" }));
    expect((await latestRun(dir))?.command).toBe("render");
  });

  it("returns null when the folder doesn't exist", async () => {
    expect(await latestRun(join(tmpdir(), "does-not-exist-runs"))).toBeNull();
  });
});

describe("latestRunWhere", () => {
  it("finds the newest matching run even when other runs came after it", async () => {
    const dir = mkdtempSync(join(tmpdir(), "runs-"));
    writeFileSync(join(dir, "20261218T005000Z-aaaa.events.jsonl"),
      [line(1, "run_started", { command: "render", purpose: "final" }), line(2, "run_failed", { error: "keyframe past the end" })].join("\n"));
    writeFileSync(join(dir, "20261218T010000Z-bbbb.events.jsonl"),
      [line(1, "run_started", { command: "render", purpose: "test" }), line(2, "run_finished", { status: "ok" })].join("\n"));
    const finalRender = await latestRunWhere(dir, (run) => run.command === "render" && run.purpose === "final");
    expect(finalRender).toMatchObject({ status: "failed", purpose: "final" });
    expect(await latestRunWhere(dir, (run) => run.command === "scan")).toBeNull();
    expect(await latestRunWhere(join(dir, "missing"), () => true)).toBeNull();
  });
});
