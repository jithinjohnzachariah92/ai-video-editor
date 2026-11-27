import { spawn } from "node:child_process";
import { describe, expect, it } from "vitest";

import { parseRunEvents, secondsLeft, summarizeRun } from "@/lib/runSummary";
import { createActivityTracker, nextActivity } from "@/server/agent/agentActivity";
import { isToolkitProcess, withLiveness } from "@/server/events/runLiveness";

const lines = (...events: object[]) => events.map((e, i) => JSON.stringify({ ts: `2026-11-27T10:00:${String(i).padStart(2, "0")}Z`, run: "r1", seq: i + 1, ...e })).join("\n");

describe("run summaries", () => {
  it("tells the endings apart", () => {
    const status = (...ending: object[]) => summarizeRun(parseRunEvents(lines({ type: "run_started", command: "render", pid: 42 }, ...ending)))!.status;
    expect(status()).toBe("running");
    expect(status({ type: "run_finished" })).toBe("ok");
    expect(status({ type: "run_failed", error: "bad" })).toBe("failed");
    expect(status({ type: "run_failed", stopped: true })).toBe("stopped");
    expect(status({ type: "run_interrupted", reason: "SIGTERM" })).toBe("interrupted");
  });

  it("estimates time left from its own pace, ignoring cached shots", () => {
    const run = summarizeRun(parseRunEvents(lines(
      { type: "run_started", command: "render", pid: 42, resume_of: "r0" },
      { type: "timeline", shots: 10 },
      { type: "shot_finished", cached: true, seconds: 0 },
      { type: "shot_finished", cached: false, seconds: 4 },
      { type: "shot_finished", cached: false, seconds: 6 },
    )))!;
    expect(run).toMatchObject({ shotsDone: 3, shotsTotal: 10, encodedShots: 2, encodeSeconds: 10, pid: 42, resumeOf: "r0" });
    expect(secondsLeft(run)).toBe(35); // 7 shots x 5 s
    expect(secondsLeft({ ...run, status: "ok" })).toBeNull();
  });
});

describe("liveness", () => {
  it("knows a toolkit process by identity, not just its id", async () => {
    const fake = spawn("bash", ["-c", "exec -a ave sleep 5"]);
    const other = spawn("sleep", ["5"]);
    await new Promise((r) => setTimeout(r, 200));
    try {
      expect(await isToolkitProcess(fake.pid!)).toBe(true);
      expect(await isToolkitProcess(other.pid!)).toBe(false);         // alive, but not ours (a reused id)
      expect(await isToolkitProcess(999_999)).toBe(false);
    } finally {
      fake.kill();
      other.kill();
    }
  });

  it("turns a 'running' run whose process is gone into 'interrupted'", async () => {
    const run = summarizeRun(parseRunEvents(lines({ type: "run_started", command: "render", pid: 999_999 })))!;
    expect((await withLiveness(run))!.status).toBe("interrupted");
    expect((await withLiveness({ ...run, status: "ok" }))!.status).toBe("ok");
  });
});

describe("agent activity", () => {
  it("follows the agent's events", () => {
    const at = "2026-11-27T10:00:00Z";
    expect(nextActivity({ at, kind: "tool_call", id: "t", name: "Bash", summary: "bin/ave render reel --detach" }))
      .toEqual({ phase: "tool", label: "Bash: bin/ave render reel --detach" });
    expect(nextActivity({ at, kind: "approval_request", id: "a", toolName: "Write", summary: "x", detail: "" })?.phase).toBe("approval");
    expect(nextActivity({ at, kind: "turn_done", ok: true, seconds: 3, turns: 1 })?.phase).toBe("background");
    expect(nextActivity({ at, kind: "session", sessionId: "s", model: "m", credential: "oauth" })).toBeUndefined();
  });

  it("keeps the timer for the same activity and reports server-side elapsed seconds", () => {
    let now = 1_000_000;
    const published: unknown[] = [];
    const tracker = createActivityTracker((_k, a) => published.push(a), () => now);
    const at = "2026-11-27T10:00:00Z";
    tracker.observe("reel", { at, kind: "user", text: "go" });
    now += 30_000;
    tracker.observe("reel", { at, kind: "assistant_text", text: "thinking more" }); // same activity: no reset
    expect(tracker.snapshot("reel")).toEqual({ phase: "thinking", label: "Thinking", elapsedSeconds: 30 });
    tracker.clear("reel");
    expect(tracker.snapshot("reel")).toBeNull();
    expect(published).toHaveLength(2);
  });
});
