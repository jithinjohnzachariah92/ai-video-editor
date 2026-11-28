import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { beforeEach, describe, expect, it } from "vitest";

import { createAgentRunner, isTransientError, type QueryFn } from "@/server/agent/agentRunner";
import { latestTurn, markRunningTurnsInterrupted, resumePrompt, startTurn } from "@/server/agent/turnStore";
import { openDatabase } from "@/server/db/client";
import { editConversation } from "@/server/agent/conversations";

const reel = editConversation("reel");
const other = editConversation("other");

const init = { type: "system", subtype: "init", session_id: "sess-1", model: "m", apiKeySource: "oauth" } as unknown as SDKMessage;
const result = { type: "result", subtype: "success", is_error: false, duration_ms: 1000, num_turns: 1, result: "ok" } as unknown as SDKMessage;

describe("agent turns", () => {
  let db: ReturnType<typeof openDatabase>;
  beforeEach(() => {
    const home = mkdtempSync(join(tmpdir(), "media-"));
    process.env.AVE_HOME = home;
    db = openDatabase(join(home, "studio.db"));
  });

  it("records a finished turn", async () => {
    const runner = createAgentRunner({ queryFn: async function* () { yield init; yield result; }, getDb: () => db, repoRoot: () => "/r", mediaHome: () => "/m" });
    await runner.sendMessage(reel, "make it");
    expect(latestTurn(db, reel)).toMatchObject({ status: "done", prompt: "make it", source: "user" });
  });

  it("marks turns a dead process left running as interrupted, with a resume prompt", () => {
    startTurn(db, reel, "render the vlog", "user");
    expect(markRunningTurnsInterrupted(db)).toBe(1);
    const turn = latestTurn(db, reel)!;
    expect(turn.status).toBe("interrupted");
    expect(resumePrompt(turn)).toContain("render the vlog");
    expect(markRunningTurnsInterrupted(db)).toBe(0);
  });

  it("retries a dropped connection by resuming the session, then gives up on real errors", async () => {
    let calls = 0;
    const prompts: string[] = [];
    const flaky: QueryFn = ({ prompt }) => (async function* () {
      calls += 1;
      prompts.push(prompt);
      yield init;
      if (calls === 1) throw new Error("fetch failed: ECONNRESET");
      yield result;
    })();
    const runner = createAgentRunner({ queryFn: flaky, getDb: () => db, repoRoot: () => "/r", mediaHome: () => "/m", retryDelaysMs: [10] });
    await runner.sendMessage(reel, "go");
    expect(calls).toBe(2);
    expect(prompts[1]).toContain("connection dropped");
    expect(latestTurn(db, reel)?.status).toBe("done");

    const broken: QueryFn = () => (async function* () { yield init; throw new Error("bad tool input"); })();
    const runner2 = createAgentRunner({ queryFn: broken, getDb: () => db, repoRoot: () => "/r", mediaHome: () => "/m", retryDelaysMs: [10] });
    await runner2.sendMessage(other, "go");
    expect(latestTurn(db, other)).toMatchObject({ status: "failed", error: "bad tool input" });
  });

  it("classifies transient errors", () => {
    expect(isTransientError("request to api failed: socket hang up")).toBe(true);
    expect(isTransientError("API Error: 529 overloaded")).toBe(true);
    expect(isTransientError("Invalid tool input")).toBe(false);
  });
});
