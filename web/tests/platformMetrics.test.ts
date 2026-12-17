import { describe, expect, it } from "vitest";

import {
  aiUsage, buildReport, compare, findingCode, fixOutcomes, previousRange, rangeDays, reliability, throughput,
  type PlatformData, type RunRecord, type TurnRecord,
} from "@/lib/platformMetrics";
import { runRecordOf } from "@/server/platform/platformData";

const R = { from: "2026-12-01", to: "2026-12-14" };

const run = (over: Partial<RunRecord>): RunRecord => ({
  id: "r", project: "p", command: "render", args: [], purpose: "final", startedAt: "2026-12-05T10:00:00Z", seconds: 60,
  status: "ok", error: null, shots: [], checks: [], ...over,
});
const turn = (over: Partial<TurnRecord>): TurnRecord => ({
  project: "p", sessionId: "s", scope: "edit", source: "user", status: "done", startedAt: "2026-12-05T10:00:00Z",
  endedAt: "2026-12-05T10:01:00Z", inputTokens: 100, outputTokens: 1000, cacheReadTokens: 10_000, cacheWriteTokens: 0,
  costUsd: 0.5, limitHit: false, planWindowStatus: null, ...over,
});
const data = (over: Partial<PlatformData> = {}): PlatformData => ({
  projects: [{ name: "p", kind: "project", createdAt: "2026-12-02T09:00:00Z" }, { name: "_ideas", kind: "space", createdAt: "2026-12-02T09:00:00Z" }],
  runs: [], turns: [], approvals: [], uploads: [], videos: [], insights: [], experiments: [], syncedAt: null, ...over,
});
const fig = (s: { figures: { id: string }[] }, id: string) => s.figures.find((f) => f.id === id) as never as { value: number | null; display: string; evidence: string; n: number | null };

describe("ranges", () => {
  it("counts days inclusively and finds the period before", () => {
    expect(rangeDays(R)).toBe(14);
    expect(previousRange(R)).toEqual({ from: "2026-11-17", to: "2026-11-30" });
  });
});

describe("throughput", () => {
  it("counts finished videos once per project, inside the period only", () => {
    const d = data({ runs: [run({ id: "a" }), run({ id: "b" }), run({ id: "c", project: "q" }), run({ id: "d", startedAt: "2026-11-20T00:00:00Z", project: "old" }),
      run({ id: "e", purpose: "test", project: "t" }), run({ id: "f", status: "failed", project: "x" })] });
    const t = throughput(d, R);
    expect(fig(t, "videos_finished").value).toBe(2);
    expect(fig(t, "projects_created").value).toBe(1);          // spaces aren't projects
  });
});

describe("findings", () => {
  it("uses the stored code, or infers one from older wording", () => {
    expect(findingCode({ code: "true_peak", problem: "anything" })).toEqual({ code: "true_peak", inferred: false });
    expect(findingCode({ problem: "true peak -0.9 dBFS: likely to clip" })).toEqual({ code: "true_peak", inferred: true });
    expect(findingCode({ problem: "a face is half out of the frame at the side" }).code).toBe("face_half_out");
    expect(findingCode({ problem: "something new" }).code).toBe("other");
  });

  it("a FIX is resolved when a later check of the same file stops reporting it", () => {
    const check = (at: string, codes: string[]) => ({ at, file: "/m/export/a.mp4", is4k: true, lufs: -14, peak: -1.2,
      findings: codes.map((code) => ({ level: "fix" as const, code, inferred: false })) });
    const out = fixOutcomes([check("2026-12-05T10:00:00Z", ["true_peak", "black_gap"]), check("2026-12-05T11:00:00Z", ["black_gap"])]);
    expect(out.filter((o) => o.at.startsWith("2026-12-05T10")).map((o) => [o.code, o.resolved])).toEqual([["true_peak", true], ["black_gap", false]]);
    expect(out.find((o) => o.at.startsWith("2026-12-05T11"))!.resolved).toBe(false);   // never checked again: open
  });
});

describe("reliability", () => {
  it("times approval waits from the render (publish) and the last package save (package)", () => {
    const d = data({
      runs: [run({ id: "rx", startedAt: "2026-12-05T10:00:00Z", seconds: 600 }),
        run({ id: "pk", command: "package", purpose: null, args: ["p", "--file", "-"], startedAt: "2026-12-05T11:00:00Z" }),
        run({ id: "read", command: "package", purpose: null, args: ["p"], startedAt: "2026-12-05T11:20:00Z" })],
      approvals: [{ project: "p", gate: "publish", decision: "approved", subject: "rx", decidedAt: "2026-12-05T10:40:00Z" },
        { project: "p", gate: "package", decision: "approved", subject: "rx:abc", decidedAt: "2026-12-05T11:30:00Z" }],
    });
    const r = reliability(d, R);
    expect(fig(r, "approval_wait").value).toBe(30 * 60);       // render finished 10:10, approved 10:40
    expect(fig(r, "package_wait").value).toBe(30 * 60);        // reading a package isn't saving it
  });

  it("counts a failed render as recovered when a later final render of the project succeeds", () => {
    const d = data({ runs: [run({ id: "f", status: "failed", error: "keyframe 2: t=4.5 is after the shot ends" }), run({ id: "ok", startedAt: "2026-12-06T10:00:00Z" })] });
    const r = reliability(d, R);
    expect(fig(r, "recovered").display).toBe("1 of 1");
    expect(r.notes?.[0]).toContain("keyframe N: t=N");
    const twoCases = data({ runs: [run({ id: "a", status: "failed", error: "shot 2 (IMG_1.mov): keyframe 2" }),
      run({ id: "b", status: "failed", error: "shot 3 (IMG_4.MOV): keyframe 2" })] });
    expect(reliability(twoCases, R).notes).toEqual(["2× render: shot N (img_N.mov): keyframe N"]);
  });

  it("4K and true-peak figures count deliverables in export/ only", () => {
    const c = (file: string, is4k: boolean) => ({ at: "2026-12-05T10:00:00Z", file, is4k, lufs: -14, peak: -1.2, findings: [] });
    const d = data({ runs: [run({ checks: [c("/m/export/a.mp4", true), c("/m/_working/p/tests/t.mp4", false)] })] });
    expect(fig(reliability(d, R), "is_4k").display).toBe("1 of 1");
  });
});

describe("AI usage", () => {
  it("separates turns the studio started, and says when tokens weren't recorded", () => {
    const d = data({ turns: [turn({}), turn({ source: "studio" }), turn({ inputTokens: null, outputTokens: null, cacheReadTokens: null })] });
    const a = aiUsage(d, R);
    expect(a.figures.find((f) => f.id === "turns")!.note).toContain("33%");
    expect(fig(a, "token_coverage").display).toBe("2 of 3");
    expect(fig(aiUsage(data({ turns: [turn({ inputTokens: null })] }), R), "output_tokens").evidence).toBe("unavailable");
  });

  it("suggests fresh sessions only when late turns re-read far more context than early ones", () => {
    const grow = Array.from({ length: 16 }, (_, i) => turn({ startedAt: `2026-12-05T10:${String(i).padStart(2, "0")}:00Z`, cacheReadTokens: 10_000 * (i + 1) }));
    expect(aiUsage(data({ turns: grow }), R).suggestions.map((s) => s.title)).toContain("Start a fresh session per stage");
    const flat = grow.map((t) => ({ ...t, cacheReadTokens: 10_000 }));
    expect(aiUsage(data({ turns: flat }), R).suggestions).toEqual([]);
  });
});

describe("compare", () => {
  it("judges each figure by its own direction and ignores small changes", () => {
    const now = buildReport(data({ runs: [run({ status: "ok" }), run({ id: "x", status: "failed", project: "q" })] }), R);
    const before = buildReport(data({ runs: [run({ startedAt: "2026-11-20T10:00:00Z" })] }), previousRange(R));
    const c = compare(now, before).get("render_success");
    expect([c?.verdict, c?.beforeDisplay]).toEqual(["worse", "1 of 1"]);   // the earlier value as it was shown then
  });
});

describe("run logs", () => {
  it("reads a toolkit-wide run's project from its first argument", () => {
    const events = [
      { ts: "2026-12-05T10:00:00Z", run: "r1", seq: 0, type: "run_started", command: "package", argv: ["package", "p", "--file", "-"] },
      { ts: "2026-12-05T10:00:02Z", run: "r1", seq: 1, type: "run_finished", status: "ok", seconds: 2 },
    ];
    const rec = runRecordOf(events, "_shared", new Set(["p"]))!;
    expect([rec.project, rec.command, rec.args, rec.status, rec.seconds]).toEqual(["p", "package", ["p", "--file", "-"], "ok", 2]);
    const failed = runRecordOf([events[0], { ts: "x", run: "r1", seq: 1, type: "run_failed", error: "boom", stopped: true }], "_shared")!;
    expect([failed.status, failed.project]).toEqual(["stopped", null]);
  });
});
