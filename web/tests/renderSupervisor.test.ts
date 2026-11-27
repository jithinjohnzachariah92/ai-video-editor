import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import type { Notice } from "@/server/agent/agentEvents";
import { openDatabase } from "@/server/db/client";
import { runNotices } from "@/server/db/schema";
import { MAX_RESUMES, createRenderSupervisor, interruptionStreak } from "@/server/jobs/renderSupervisor";
import type { RunSummary } from "@/lib/runSummary";

const iso = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();

const writeRun = (home: string, runId: string, ending: object | null, extra: object = {}) => {
  const dir = join(home, "_working", "reel", "runs");
  mkdirSync(dir, { recursive: true });
  const events = [{ ts: iso(5), run: runId, seq: 1, type: "run_started", command: "render", pid: 999_999, ...extra },
    { ts: iso(4), run: runId, seq: 2, type: "timeline", shots: 10 },
    ...(ending ? [{ ts: iso(1), run: runId, seq: 3, ...ending }] : [])];
  writeFileSync(join(dir, `${runId}.events.jsonl`), events.map((e) => JSON.stringify(e)).join("\n") + "\n");
};

describe("render supervisor", () => {
  let home: string;
  let woke: string[];
  let notices: Notice[];
  let resumed: string[];
  let watching: boolean;
  let busy: boolean;
  let supervisor: ReturnType<typeof createRenderSupervisor>;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "media-"));
    process.env.AVE_HOME = home;
    mkdirSync(join(home, "projects", "reel"), { recursive: true });
    const db = openDatabase(join(home, "studio.db"));
    woke = []; notices = []; resumed = []; watching = false; busy = false;
    supervisor = createRenderSupervisor({
      getDb: () => db,
      isBusy: () => busy,
      wakeAgent: (_p, m) => woke.push(m),
      watching: () => watching,
      resumeRender: async (_p, runId) => { resumed.push(runId); },
      postNotice: (_p, n) => notices.push(n),
    });
  });

  it("resumes an interrupted render once, even if checked again", async () => {
    writeRun(home, "20261127T090000Z-aaaa", { type: "run_interrupted", reason: "SIGTERM" });
    await supervisor.checkAll();
    await supervisor.checkAll();
    expect(resumed).toEqual(["20261127T090000Z-aaaa"]);
    expect(notices[0]).toMatchObject({ tone: "info" });
  });

  it("treats a 'running' render whose process is gone as interrupted", async () => {
    writeRun(home, "20261127T090000Z-bbbb", null);
    await supervisor.checkAll();
    expect(resumed).toEqual(["20261127T090000Z-bbbb"]);
  });

  it("stops resuming after repeated interruptions and says so", async () => {
    const ids = Array.from({ length: MAX_RESUMES + 1 }, (_, i) => `20261127T09000${i}Z-cccc`);
    ids.forEach((id, i) => writeRun(home, id, { type: "run_interrupted", reason: "SIGHUP" }, i ? { resume_of: ids[i - 1] } : {}));
    const run = (await supervisor.latestRunOf("reel")) as RunSummary;
    expect(await interruptionStreak(join(home, "_working", "reel", "runs"), run)).toBe(MAX_RESUMES + 1);
    await supervisor.handleRun("reel", run);
    expect(resumed).toEqual([]);
    expect(notices[0]).toMatchObject({ tone: "warn" });
  });

  it("wakes the agent when someone is watching, otherwise leaves a notice with a button", async () => {
    writeRun(home, "20261127T091000Z-dddd", { type: "run_finished", seconds: 600 });
    watching = true;
    busy = true;
    await supervisor.checkAll();
    expect(woke).toEqual([]);                                       // agent busy: try again later
    busy = false;
    await supervisor.checkAll();
    expect(woke).toHaveLength(1);
    expect(woke[0]).toContain("finished in 10 min");

    writeRun(home, "20261127T092000Z-eeee", { type: "run_failed", error: "ffmpeg failed" });
    watching = false;
    await supervisor.checkAll();
    expect(notices.at(-1)).toMatchObject({ tone: "warn", action: { label: "Ask the agent why" } });
    expect(woke).toHaveLength(1);
  });

  it("leaves test renders alone (no resume, no notice)", async () => {
    writeRun(home, "20261127T094000Z-aaaa", { type: "run_interrupted", reason: "SIGTERM" }, { purpose: "test" });
    await supervisor.checkAll();
    expect([resumed, woke, notices].map((x) => x.length)).toEqual([0, 0, 0]);
  });

  it("does nothing for user stops, and records old runs silently", async () => {
    writeRun(home, "20261127T093000Z-ffff", { type: "run_failed", stopped: true });
    await supervisor.checkAll();
    expect([resumed, woke, notices].map((x) => x.length)).toEqual([0, 0, 0]);
    const db = openDatabase(join(home, "studio.db"));
    expect(db.select().from(runNotices).all()).toHaveLength(1);
  });
});
