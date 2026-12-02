import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { evaluateExperiment, experimentLine, type Experiment } from "@/lib/experiments";
import type { VideoRecord } from "@/lib/insights";
import { COMPUTED_VALUES, descriptionTraits, editTraits, lengthTrait, titleTraits } from "@/lib/traits";
import { conversation, editConversation } from "@/server/agent/conversations";
import { scopeProfile } from "@/server/agent/agentEnvironment";
import { insightToolHandlers } from "@/server/agent/studioTools";
import { listExperiments, proposalProblems, refreshExperiments, startExperiment, stopExperiment } from "@/server/analytics/experiments";
import { openDatabase, type StudioDb } from "@/server/db/client";

const vid = (id: string, publishedAt: string, traits: Record<string, string>, relViews7: number | null, short = false): VideoRecord => ({
  youtubeId: id, title: id, short, project: null, publishedAt, traits,
  metrics: { relViews7, subsPer1k: null, discovery: null, ctr: null, viewedPct: null, hookHold: null, views7: null },
});

const before = ["2026-09-01", "2026-09-10", "2026-09-20", "2026-10-01"].map((d, i) => vid(`b${i}`, `${d}T10:00:00Z`, { desc_chapters: "no" }, [0.8, 1, 1.2, 1][i]));
const spec = { kind: "videos" as const, trait: "desc_chapters", value: "yes", metric: "relViews7" as const, target: 3, startedAt: "2026-11-01T00:00:00Z" };

describe("trait values", () => {
  it("lists every value the computed traits produce", () => {
    const produced = { ...titleTraits("Top 10 #a #b #c #d? 2026: x"), ...descriptionTraits("0:00 a\n1:00 b\n2:00 c https://x"),
      ...editTraits({ hook_text_in_first_1_5s: true, avg_shot_s: 4, music: false, map_shots: 2, text_items: 2 }),
      length: lengthTrait(30, true)!, ...titleTraits("plain"), ...descriptionTraits("x".repeat(1200)) };
    for (const [trait, value] of Object.entries(produced)) expect(COMPUTED_VALUES[trait], trait).toContain(value);
  });
});

describe("evaluating an experiment", () => {
  it("waits until enough treated videos are measured", () => {
    const records = [...before, vid("t1", "2026-11-05T10:00:00Z", { desc_chapters: "yes" }, 1.6), vid("t2", "2026-11-12T10:00:00Z", { desc_chapters: "yes" }, null)];
    const r = evaluateExperiment(spec, records);
    expect(r.treated.videos.map((v) => v.youtubeId)).toEqual(["t1", "t2"]);
    expect(r.treated.measured).toBe(1);
    expect(r.verdict).toBeNull();
    expect(r.before.typical).toBe(1);
  });

  it("concludes against the channel's usual before the test, reporting untreated videos alongside", () => {
    const records = [...before,
      vid("t1", "2026-11-05T10:00:00Z", { desc_chapters: "yes" }, 1.6), vid("u1", "2026-11-08T10:00:00Z", { desc_chapters: "no" }, 0.9),
      vid("t2", "2026-11-12T10:00:00Z", { desc_chapters: "yes" }, 1.2), vid("t3", "2026-11-19T10:00:00Z", { desc_chapters: "yes" }, 1.4),
      vid("t4", "2026-11-26T10:00:00Z", { desc_chapters: "yes" }, 0.1), // beyond the target: not counted
      vid("s1", "2026-11-06T10:00:00Z", { desc_chapters: "yes" }, 9, true), // a Short: other kind
    ];
    const r = evaluateExperiment(spec, records);
    expect(r.treated.videos.map((v) => v.youtubeId)).toEqual(["t1", "t2", "t3"]);
    expect(r.treated.typical).toBe(1.4);
    expect(r.verdict).toBe("helped");
    expect(r.lift).toBeCloseTo(0.4);
    expect(r.confidence).toBe("anecdotal");
    expect(r.alongside.videos.map((v) => v.youtubeId)).toEqual(["u1"]); // t4 has the trait but is beyond the target
    expect(experimentLine({ ...spec, id: 1, hypothesis: "h", basis: "b", status: "concluded", endedAt: null, stopReason: null, result: r } as Experiment))
      .toMatch(/^Tested desc chapters: yes on videos: helped \(first-week views relative to the channel's usual then 1\.4× vs 1\.0× before; 3 vs 4 videos; anecdotal\)/);
  });
});

describe("experiments in the studio", () => {
  let db: StudioDb;
  beforeEach(() => {
    const home = mkdtempSync(join(tmpdir(), "media-"));
    process.env.AVE_HOME = home;
    db = openDatabase(join(home, "studio.db"));
  });

  const proposal = { kind: "videos" as const, trait: "desc_chapters", value: "yes", metric: "relViews7" as const, hypothesis: "Chapters lift first weeks", basis: "emerging: 2.2× vs 1.0×, 5 vs 47 videos" };

  it("checks a proposal, allows one running test per kind, and concludes it from the records", () => {
    expect(proposalProblems(db, { ...proposal, metric: "ctr" }, before).join()).toMatch(/ctr can only judge/);
    expect(proposalProblems(db, { ...proposal, value: "maybe" }, before).join()).toMatch(/desc_chapters must be one of: yes, no/);
    expect(proposalProblems(db, { ...proposal, trait: "topic", value: "London Travel!" }, before).join()).toMatch(/topic must be 2-30 lowercase/);
    expect(proposalProblems(db, { ...proposal, trait: "captions", value: "karaoke" }, [vid("x", "2026-01-01", { captions: "word" }, 1)]).join())
      .toMatch(/captions values on this channel: word/);
    expect(proposalProblems(db, { ...proposal, target: 20 }, before).join()).toMatch(/target must be 3-10/);
    expect(proposalProblems(db, proposal, before)).toEqual([]);
    const e = startExperiment(db, { ...proposal, target: 3 }, "_ideas", new Date("2026-11-01T00:00:00Z"));
    expect(proposalProblems(db, { ...proposal, trait: "title_number" }, before).join()).toMatch(/already running \(#1/);
    expect(proposalProblems(db, { ...proposal, kind: "shorts" }, before)).toEqual([]);

    const treated = ["05", "12", "19"].map((d, i) => vid(`t${i}`, `2026-11-${d}T10:00:00Z`, { desc_chapters: "yes" }, 1.5));
    expect(refreshExperiments(db, [...before, ...treated.slice(0, 2)])[0]).toMatchObject({ id: e.id, status: "running" });
    const [done] = refreshExperiments(db, [...before, ...treated]);
    expect(done).toMatchObject({ status: "concluded", result: { verdict: "helped" } });
    // Frozen: new data doesn't rewrite a concluded result.
    refreshExperiments(db, [...before, ...treated.map((t) => ({ ...t, metrics: { ...t.metrics, relViews7: 0.1 } }))]);
    expect(listExperiments(db)[0].result?.verdict).toBe("helped");
  });

  it("stops only a running experiment", () => {
    const e = startExperiment(db, proposal, "vlog");
    expect(stopExperiment(db, e.id, "creator changed the format")).toMatchObject({ status: "stopped", stopReason: "creator changed the format" });
    expect(stopExperiment(db, e.id, "again")).toBeNull();
  });

  it("asks the creator before starting one, and reports problems to the agent", async () => {
    expect(scopeProfile(editConversation("vlog")).allowedTools).not.toContain("mcp__studio__start_experiment");
    expect(scopeProfile(conversation("vlog", "youtube")).allowedTools).toContain("mcp__studio__stop_experiment");
    const deps = { getDb: () => db, fetchFn: fetch, search: async () => { throw new Error("x"); }, chart: async () => { throw new Error("x"); } };
    const h = insightToolHandlers(editConversation("_ideas"), deps);
    expect(await h.start_experiment({ ...proposal, metric: "ctr" })).toMatchObject({ isError: true });
    const ok = await h.start_experiment(proposal);
    expect(JSON.parse(ok.content[0].text).started).toMatch(/^Running since .*desc chapters: yes on videos\. Apply it to the next videos/);
    expect((await h.growth_brief()).content[0].text).toMatch(/No channel analytics yet/);
  });
});
