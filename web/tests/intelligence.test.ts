import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { baselines, computeInsights, confidenceFor, median, type VideoRecord } from "@/lib/insights";
import { editTraits, lengthTrait, titleTraits, validDeclared, videoTraits } from "@/lib/traits";
import { conversation, editConversation } from "@/server/agent/conversations";
import { insightToolHandlers } from "@/server/agent/studioTools";
import { readProjectTraits, saveVideoTraits, videoDeclaredTraits, videoRecords } from "@/server/analytics/intelligence";
import { DAILY_SEARCHES, nicheResearch, scoreOutliers, SearchBudgetUsed } from "@/server/analytics/niche";
import { replaceRetention, upsertDaily, upsertReach, upsertVideos } from "@/server/analytics/store";
import { openDatabase } from "@/server/db/client";
import type { FetchFn } from "@/server/youtube/googleAuth";

const rec = (id: string, traits: Record<string, string>, metrics: Partial<VideoRecord["metrics"]>, short = false): VideoRecord => ({
  youtubeId: id, title: id, short, project: null, traits,
  metrics: { ctr: null, viewedPct: null, hookHold: null, views7: null, ...metrics },
});

describe("traits", () => {
  it("reads a title's shape", () => {
    expect(titleTraits("London Christmas Lights 2026: The Best Walking Route (With Maps)")).toEqual({
      title_length: "over 60 chars", title_number: "no", title_year: "yes", title_question: "no", title_separator: "yes", title_caps: "no",
    });
    expect(titleTraits("We Finally Found Out the Baby's Gender!")).toMatchObject({ title_length: "under 40 chars", title_separator: "no" });
    expect(titleTraits("5 DAYS in the NICU")).toMatchObject({ title_number: "yes", title_caps: "yes" });
  });

  it("buckets length by kind and reads the edit's techniques", () => {
    expect(lengthTrait(32, true)).toBe("20-40 s");
    expect(lengthTrait(434, false)).toBe("5-10 min");
    expect(editTraits({ hook_text_in_first_1_5s: true, avg_shot_s: 4.34, music: true, captions: "none", transition: "cut", map_shots: 13 }))
      .toEqual({ hook_text: "yes", pace: "steady (3-6 s)", music: "yes", captions: "none", transition: "cut", maps: "yes" });
    expect(videoTraits({ title: "x", durationSeconds: 30, short: true }, null, { thumb_text: "none" })).toMatchObject({ length: "20-40 s", thumb_text: "none" });
  });

  it("accepts only known declared traits and values", () => {
    expect(validDeclared({ thumb_subject: "lights", music_source: "trending sound (app)" })).toEqual([]);
    expect(validDeclared({ thumb_subject: "kittens" })[0]).toMatch(/must be one of/);
    expect(validDeclared({ mood: "happy" })[0]).toMatch(/isn't a trait/);
  });
});

describe("insights", () => {
  it("compares like with like, reports the evidence and an honest confidence", () => {
    const records = [
      rec("a", { thumb_subject: "people" }, { ctr: 0.08 }), rec("b", { thumb_subject: "people" }, { ctr: 0.06 }),
      rec("c", { thumb_subject: "landmark" }, { ctr: 0.03 }), rec("d", { thumb_subject: "landmark" }, { ctr: 0.04 }),
      rec("s1", { thumb_subject: "landmark" }, { ctr: 0.2 }, true), // a short: never compared with videos
    ];
    const [insight] = computeInsights(records);
    expect(insight).toMatchObject({
      kind: "videos", metric: "ctr", trait: "thumb_subject", confidence: "anecdotal",
      better: { value: "people", median: 0.07, n: 2 }, worse: { value: "landmark", median: 0.035, n: 2 },
    });
    expect(insight.statement).toBe("Videos with thumb subject: people had a higher impressions CTR (7.0% vs 3.5% for thumb subject: landmark; 2 vs 2 videos).");
    expect(insight.videos.sort()).toEqual(["a", "b", "c", "d"]);
  });

  it("stays quiet on small differences and on traits that don't vary", () => {
    expect(computeInsights([rec("a", { pace: "fast (under 3 s a shot)" }, { viewedPct: 40 }), rec("b", { pace: "slow (over 6 s)" }, { viewedPct: 42 })])).toEqual([]);
    expect(computeInsights([rec("a", { music: "yes" }, { viewedPct: 40 }), rec("b", { music: "yes" }, { viewedPct: 60 })])).toEqual([]);
  });

  it("labels confidence by the smaller group, and gives the channel's usual values", () => {
    expect([confidenceFor(4), confidenceFor(5), confidenceFor(15)]).toEqual(["anecdotal", "emerging", "consistent"]);
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 10])).toBe(2.5);
    const b = baselines([rec("a", {}, { ctr: 0.05 }), rec("b", {}, { ctr: 0.07 }), rec("s", {}, { hookHold: 0.7 }, true)]);
    expect(b.videos.ctr?.median).toBeCloseTo(0.06);
    expect(b.videos.ctr?.n).toBe(2);
    expect(b.shorts.hookHold).toEqual({ median: 0.7, n: 1 });
    expect(b.shorts.ctr).toBeNull();
  });
});

describe("the channel's records", () => {
  let db: ReturnType<typeof openDatabase>;
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "media-"));
    process.env.AVE_HOME = home;
    db = openDatabase(join(home, "studio.db"));
  });

  it("counts a metric only once there's enough data, and merges declared traits", () => {
    const base = { description: "", thumbnailUrl: null, likeCount: null, commentCount: null, privacy: "public", vertical: false };
    upsertVideos(db, [
      { ...base, youtubeId: "old", title: "Old video", publishedAt: "2026-11-01T10:00:00Z", durationSeconds: 600, viewCount: 500 },
      { ...base, youtubeId: "new", title: "New video", publishedAt: "2026-11-29T10:00:00Z", durationSeconds: 600, viewCount: 10 },
      { ...base, youtubeId: "hidden", title: "Private", publishedAt: "2026-11-01T10:00:00Z", durationSeconds: 60, viewCount: 0, privacy: "private" },
    ], new Map(), "2026-12-02T00:00:00Z");
    const day = (id: string, d: string, views: number) => ({ youtubeId: id, day: d, views, minutesWatched: 1, averageViewPercentage: 50, engagedViews: null, averageViewDuration: null, likes: null, comments: null, shares: null, subscribersGained: null });
    upsertDaily(db, [day("old", "2026-11-01", 100), day("old", "2026-11-05", 50), day("old", "2026-11-20", 999), day("new", "2026-11-29", 10)]);
    upsertReach(db, [{ youtubeId: "old", day: "2026-11-02", impressions: 400, ctr: 0.05 }, { youtubeId: "new", day: "2026-11-30", impressions: 40, ctr: 0.2 }]);
    replaceRetention(db, "old", [{ youtubeId: "old", position: 0, watchRatio: 1, relativePerformance: null, capturedOn: "x" }, { youtubeId: "old", position: 0.1, watchRatio: 0.6, relativePerformance: null, capturedOn: "x" }]);
    saveVideoTraits(db, "old", { thumb_subject: "people" });

    const records = videoRecords(db, "2026-12-02");
    expect(records.map((r) => r.youtubeId).sort()).toEqual(["new", "old"]); // private videos aren't compared
    const old = records.find((r) => r.youtubeId === "old")!;
    expect(old.metrics.views7).toBe(150); // only days 1-7 count
    expect(old.metrics.ctr).toBe(0.05);
    expect(old.metrics.hookHold).toBeCloseTo(0.8); // 30 s = the 5% point of a 10-minute video, halfway from 1 to 0.6
    expect(old.traits).toMatchObject({ thumb_subject: "people", length: "5-10 min" });
    const fresh = records.find((r) => r.youtubeId === "new")!;
    expect(fresh.metrics).toMatchObject({ ctr: null, viewedPct: null, views7: null }); // 40 impressions, 10 views, 3 days old
    expect(videoDeclaredTraits(db, "old")).toEqual({ thumb_subject: "people" });
  });
});

describe("niche research", () => {
  let db: ReturnType<typeof openDatabase>;
  beforeEach(() => {
    const home = mkdtempSync(join(tmpdir(), "media-"));
    process.env.AVE_HOME = home;
    db = openDatabase(join(home, "studio.db"));
  });
  const fake = () => {
    const calls: string[] = [];
    const fetchFn: FetchFn = async (input) => {
      const url = new URL(String(input));
      calls.push(url.pathname + url.search);
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
      if (url.pathname.endsWith("/search")) return json({ items: [{ id: { videoId: "v1" } }, { id: { videoId: "v2" } }] });
      if (url.pathname.endsWith("/videos")) return json({ items: [
        { id: "v1", snippet: { title: "Big channel walk", channelId: "big", channelTitle: "Big", publishedAt: "2026-11-20T00:00:00Z" }, statistics: { viewCount: "200000" }, contentDetails: { duration: "PT12M" } },
        { id: "v2", snippet: { title: "Small channel breakout", channelId: "small", channelTitle: "Small", publishedAt: "2026-11-25T00:00:00Z" }, statistics: { viewCount: "90000" }, contentDetails: { duration: "PT8M" } },
      ] });
      if (url.pathname.endsWith("/channels")) return json({ items: [{ id: "big", statistics: { subscriberCount: "2000000" } }, { id: "small", statistics: { subscriberCount: "3000" } }] });
      return new Response("{}", { status: 404 });
    };
    return { calls, fetchFn };
  };
  const now = () => new Date("2026-12-02T12:00:00Z");

  it("ranks by how far a video beat its channel's size, and caches a day", async () => {
    const google = fake();
    const deps = { token: async () => "at", fetchFn: google.fetchFn, now };
    const first = await nicheResearch(db, { query: "london christmas lights", kind: "videos", days: 30 }, deps);
    expect(first.outliers.map((o) => o.title)).toEqual(["Small channel breakout", "Big channel walk"]);
    expect(first.outliers[0].outlierScore).toBe(30);
    expect(google.calls[0]).toContain("regionCode=GB");
    expect(google.calls[0]).toContain("videoDuration=medium");
    const again = await nicheResearch(db, { query: "London Christmas Lights", kind: "videos", days: 30 }, deps);
    expect(again.cached).toBe(true);
    expect(google.calls.filter((c) => c.includes("/search"))).toHaveLength(1);
  });

  it("keeps to a daily search budget", async () => {
    const google = fake();
    const deps = { token: async () => "at", fetchFn: google.fetchFn, now };
    for (let i = 0; i < DAILY_SEARCHES; i += 1) await nicheResearch(db, { query: `topic ${i}`, kind: "shorts", days: 30 }, deps);
    await expect(nicheResearch(db, { query: "one more", kind: "shorts", days: 30 }, deps)).rejects.toBeInstanceOf(SearchBudgetUsed);
    expect(scoreOutliers([{ youtubeId: "x", title: "x", channel: "c", publishedAt: "2026-12-01T12:00:00Z", durationSeconds: 1, views: 500, subscribers: 10, thumbnailUrl: null, url: "" }], now())[0])
      .toMatchObject({ outlierScore: 0.5, viewsPerDay: 500 }); // tiny channels floored at 1,000 subscribers
  });
});

describe("the agents' intelligence tools", () => {
  let db: ReturnType<typeof openDatabase>;
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "media-"));
    process.env.AVE_HOME = home;
    mkdirSync(join(home, "projects/vlog"), { recursive: true });
    db = openDatabase(join(home, "studio.db"));
  });
  const deps = () => ({ getDb: () => db, search: async () => { throw new Error("offline"); }, chart: async () => { throw new Error("offline"); } });

  it("says plainly when there's no data, and reports search failures as errors", async () => {
    const h = insightToolHandlers(editConversation("vlog"), deps());
    expect((await h.channel_insights({})).content[0].text).toMatch(/No channel analytics yet/);
    expect(await h.niche_research({ query: "x", kind: "shorts" })).toMatchObject({ isError: true });
    expect(await h.video_report({})).toMatchObject({ isError: true });
  });

  it("declares traits on this project, and on other channel videos only from the YouTube chat", async () => {
    upsertVideos(db, [{ youtubeId: "vid1", title: "Birth vlog", description: "", publishedAt: "2026-11-28T00:00:00Z", durationSeconds: 857, vertical: false, privacy: "public", thumbnailUrl: null, viewCount: 7, likeCount: null, commentCount: null }], new Map(), "x");
    const edit = insightToolHandlers(editConversation("vlog"), deps());
    expect(await edit.declare_traits({ traits: { music_source: "trending sound (app)" } })).not.toHaveProperty("isError");
    expect(readProjectTraits("vlog")).toEqual({ music_source: "trending sound (app)" });
    expect(JSON.parse(readFileSync(join(home, "projects/vlog/youtube_traits.json"), "utf8"))).toEqual({ music_source: "trending sound (app)" });
    expect(await edit.declare_traits({ traits: { thumb_faces: "yes" }, youtube_id: "vid1" })).toMatchObject({ isError: true });
    const yt = insightToolHandlers(conversation("vlog", "youtube"), deps());
    expect(await yt.declare_traits({ traits: { thumb_faces: "yes" }, youtube_id: "vid1" })).not.toHaveProperty("isError");
    expect(await yt.declare_traits({ traits: { thumb_faces: "maybe" }, youtube_id: "vid1" })).toMatchObject({ isError: true });
    expect(await yt.declare_traits({ traits: { thumb_faces: "yes" }, youtube_id: "nope" })).toMatchObject({ isError: true });
    writeFileSync(join(home, "projects/vlog/youtube_traits.json"), "not json");
    expect(readProjectTraits("vlog")).toEqual({});
  });
});
