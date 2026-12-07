import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { openDatabase } from "@/server/db/client";
import { agentTurns } from "@/server/db/schema";
import { ensureConversationOwner } from "@/server/agent/sessionStore";
import { editConversation, type Conversation } from "@/server/agent/conversations";
import { AFTER_RESET_MS, BUSY_RETRY_MS, createLimitResumer, pendingResumes, scheduleResume } from "@/server/agent/limitResume";

describe("continuing after the plan limit resets", () => {
  let db: ReturnType<typeof openDatabase>;
  let clock: number;
  let timers: { at: number; fn: () => void; cleared: boolean }[];
  let sent: { c: Conversation; text: string }[];
  let busy: boolean;

  beforeEach(() => {
    db = openDatabase(join(mkdtempSync(join(tmpdir(), "studio-")), "studio.db"));
    clock = Date.parse("2026-12-07T15:00:00Z");
    timers = [];
    sent = [];
    busy = false;
  });

  const resumer = () => createLimitResumer({
    getDb: () => db, isBusy: () => busy, send: async (c, text) => { sent.push({ c, text }); }, now: () => clock,
    setTimer: (fn, ms) => { const t = { at: clock + ms, fn, cleared: false }; timers.push(t); return t; },
    clearTimer: (t) => { (t as { cleared: boolean }).cleared = true; },
  });
  const advance = async (to: number) => {
    clock = to;
    for (const t of timers.filter((x) => !x.cleared && x.at <= to)) { t.cleared = true; t.fn(); }
    await Promise.resolve();
  };
  const limitStoppedTurn = (project: string, resetsAt: string) => {
    const id = db.insert(agentTurns).values({ projectId: ensureConversationOwner(db, project), prompt: "render the short",
      status: "failed", startedAt: "2026-12-07T14:10:00Z", limitHit: true, limitResetsAt: resetsAt }).returning({ id: agentTurns.id }).get().id;
    scheduleResume(db, id);
    return id;
  };

  it("continues the same request a minute after the reset, once", async () => {
    limitStoppedTurn("lights", "2026-12-07T19:20:00.000Z");
    const r = resumer();
    r.arm();
    r.arm(); // arming twice doesn't double it
    expect(r.armedCount()).toBe(1);
    await advance(Date.parse("2026-12-07T19:20:30Z"));
    expect(sent).toEqual([]);
    await advance(Date.parse("2026-12-07T19:20:00Z") + AFTER_RESET_MS);
    expect(sent).toHaveLength(1);
    expect(sent[0].c).toEqual(editConversation("lights"));
    expect(sent[0].text).toMatch(/usage limit.*"render the short"/);
    expect(pendingResumes(db)).toEqual([]);
  });

  it("waits while the agent is busy, then continues", async () => {
    limitStoppedTurn("lights", "2026-12-07T16:00:00.000Z");
    busy = true;
    const r = resumer();
    r.arm();
    await advance(Date.parse("2026-12-07T16:01:00Z"));
    expect(sent).toEqual([]);
    busy = false;
    await advance(Date.parse("2026-12-07T16:01:00Z") + BUSY_RETRY_MS);
    expect(sent).toHaveLength(1);
  });

  it("a new message or Stop cancels it; a stale one is dropped; a restart re-arms the rest", async () => {
    limitStoppedTurn("lights", "2026-12-07T16:00:00.000Z");
    limitStoppedTurn("old", "2026-12-06T01:00:00.000Z");      // reset 14 h ago
    limitStoppedTurn("bond", "2026-12-07T17:00:00.000Z");
    const r = resumer();
    r.arm();
    expect(r.cancel(editConversation("lights"))).toBe(1);
    expect(pendingResumes(db).map((p) => p.conversation.owner)).toEqual(["bond"]);
    const afterRestart = resumer();
    afterRestart.arm();
    await advance(Date.parse("2026-12-07T17:01:00Z"));
    expect(sent.map((s) => s.c.owner)).toEqual(["bond"]);
  });
});
