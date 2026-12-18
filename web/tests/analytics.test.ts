import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { durationSeconds, toChannelVideo } from "@/server/analytics/analyticsApi";
import {
  channelVideoRows, dailyOf, getState, reachOf, retentionOf, searchTermsOf, trafficOf, videoTotals,
} from "@/server/analytics/store";
import { dailyRange, parseReachCsv, REACH_JOB_KEY, runAnalyticsSync } from "@/server/analytics/sync";
import { openDatabase } from "@/server/db/client";
import type { FetchFn } from "@/server/youtube/googleAuth";
import { createUpload, finishUpload } from "@/server/youtube/uploadStore";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const apiError = (status: number, reason: string, message = reason) => json(status, { error: { message, errors: [{ reason }] } });

/** A fake of the Data, Analytics and Reporting APIs for one channel. */
const fakeChannel = () => {
  const state = {
    calls: [] as string[],
    jobs: [] as { id: string; reportTypeId: string }[],
    reports: [
      { id: "rep-1", startTime: "2026-11-27T08:00:00Z", endTime: "2026-11-28T08:00:00Z", createTime: "2026-11-29T01:00:00Z", downloadUrl: "https://youtubereporting.googleapis.com/v1/media/rep-1" },
      { id: "rep-2", startTime: "2026-11-28T08:00:00Z", endTime: "2026-11-29T08:00:00Z", createTime: "2026-11-30T01:00:00Z", downloadUrl: "https://youtubereporting.googleapis.com/v1/media/rep-2" },
    ],
    csv: {
      "rep-1": "date,channel_id,video_id,video_thumbnail_impressions,video_thumbnail_impressions_ctr\n20261128,UC1,vidA,1000,0.05\n20261128,UC1,vidB,200,0.02\n",
      // a revision of 28 Nov plus a new day
      "rep-2": "date,channel_id,video_id,video_thumbnail_impressions,video_thumbnail_impressions_ctr\n20261128,UC1,vidA,1100,0.06\n20261129,UC1,vidA,500,0.08\n",
    } as Record<string, string>,
    searchTermsError: false,
    dailyError: null as Response | null,
    jobGone: false,
  };
  const fetchFn: FetchFn = async (input) => {
    const url = new URL(String(input));
    state.calls.push(`${url.host}${url.pathname}${url.search}`);
    const q = url.searchParams;
    if (url.pathname.endsWith("/youtube/v3/channels")) return json(200, { items: [{ contentDetails: { relatedPlaylists: { uploads: "UU1" } } }] });
    if (url.pathname.endsWith("/youtube/v3/playlistItems")) {
      return q.get("pageToken")
        ? json(200, { items: [{ contentDetails: { videoId: "vidB" } }] })
        : json(200, { items: [{ contentDetails: { videoId: "vidA" } }], nextPageToken: "p2" });
    }
    if (url.pathname.endsWith("/youtube/v3/videos")) {
      return json(200, { items: [
        { id: "vidA", snippet: { title: "London lights", publishedAt: "2026-11-28T14:23:09Z", thumbnails: { medium: { url: "https://i.ytimg.com/a.jpg" } } },
          contentDetails: { duration: "PT7M14S" }, status: { privacyStatus: "public" }, statistics: { viewCount: "120", likeCount: "9", commentCount: "2" },
          fileDetails: { videoStreams: [{ widthPixels: 3840, heightPixels: 2160 }] } },
        { id: "vidB", snippet: { title: "Bond Street short", publishedAt: "2026-11-29T10:00:00Z" },
          contentDetails: { duration: "PT32S" }, status: { privacyStatus: "public" }, statistics: { viewCount: "40" },
          fileDetails: { videoStreams: [{ widthPixels: 2160, heightPixels: 3840 }] } },
      ] });
    }
    if (url.pathname === "/v2/reports") {
      const video = /video==(\w+)/.exec(q.get("filters") ?? "")?.[1];
      const dims = q.get("dimensions");
      if (dims === "day") {
        if (state.dailyError) return state.dailyError.clone();
        return json(200, {
          columnHeaders: ["day", "views", "engagedViews", "estimatedMinutesWatched", "averageViewDuration", "averageViewPercentage", "likes", "comments", "shares", "subscribersGained"].map((name) => ({ name })),
          rows: video === "vidA"
            ? [["2026-11-28", 80, 70, 300, 225, 52, 6, 1, 2, 3], ["2026-11-29", 40, 35, 160, 240, 55, 3, 1, 0, 1]]
            : [["2026-11-29", 40, 30, 15, 22, 70, 2, 0, 1, 0]],
        });
      }
      if (dims === "elapsedVideoTimeRatio") {
        return json(200, { columnHeaders: [{ name: "elapsedVideoTimeRatio" }, { name: "audienceWatchRatio" }, { name: "relativeRetentionPerformance" }],
          rows: [[0.01, 1.0, 0.5], [0.5, 0.45, 0.62], [1.0, 0.2, 0.55]] });
      }
      if (dims === "insightTrafficSourceType") {
        return json(200, { columnHeaders: [{ name: "insightTrafficSourceType" }, { name: "views" }, { name: "estimatedMinutesWatched" }],
          rows: [["YT_SEARCH", 70, 260], ["SUBSCRIBER", 30, 120]] });
      }
      if (dims === "insightTrafficSourceDetail") {
        if (state.searchTermsError) return apiError(400, "badRequest", "Unsupported query");
        return json(200, { columnHeaders: [{ name: "insightTrafficSourceDetail" }, { name: "views" }], rows: [["london christmas lights 2026", 50]] });
      }
    }
    return json(404, { error: { message: `unexpected ${url.pathname}` } });
  };
  // the Reporting API needs the method, so wrap
  const wrapped: FetchFn = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname === "/v1/jobs") {
      state.calls.push(`${init?.method ?? "GET"} jobs`);
      if (init?.method === "POST") {
        const job = { id: `job-${state.jobs.length + 1}`, reportTypeId: JSON.parse(String(init.body)).reportTypeId };
        state.jobs.push(job);
        return json(200, job);
      }
      return json(200, { jobs: state.jobs });
    }
    const reports = /^\/v1\/jobs\/([^/]+)\/reports$/.exec(url.pathname);
    if (reports) {
      if (state.jobGone) return apiError(404, "notFound", "job not found");
      return json(200, { reports: state.reports });
    }
    const media = /^\/v1\/media\/(.+)$/.exec(url.pathname);
    if (media) return new Response(state.csv[media[1]], { status: 200 });
    return fetchFn(input, init);
  };
  return { state, fetchFn: wrapped };
};

describe("reading YouTube's formats", () => {
  it("reads ISO durations and which way up a video is", () => {
    expect(durationSeconds("PT7M14S")).toBe(434);
    expect(durationSeconds("PT1H2M3S")).toBe(3723);
    expect(durationSeconds("P1DT1S")).toBe(86401);
    expect(durationSeconds("nonsense")).toBeNull();
    expect(toChannelVideo({ id: "x", fileDetails: { videoStreams: [{ widthPixels: 1080, heightPixels: 1920 }] } }).vertical).toBe(true);
    expect(toChannelVideo({ id: "x", fileDetails: { videoStreams: [{ widthPixels: 1920, heightPixels: 1080, rotation: "clockwise" }] } }).vertical).toBe(true);
    expect(toChannelVideo({ id: "x" }).vertical).toBeNull();
    expect(toChannelVideo({ id: "x", status: { privacyStatus: "private", publishAt: "2026-12-20T18:00:00Z" } }))
      .toMatchObject({ privacy: "private", publishAt: "2026-12-20T18:00:00Z" });
    expect(toChannelVideo({ id: "x" }).publishAt).toBeNull();
  });

  it("reads the daily reach report and refuses unexpected columns", () => {
    expect(parseReachCsv("date,channel_id,video_id,video_thumbnail_impressions,video_thumbnail_impressions_ctr\n20261128,UC1,v1,1000,0.05\n"))
      .toEqual([{ youtubeId: "v1", day: "2026-11-28", impressions: 1000, ctr: 0.05 }]);
    expect(() => parseReachCsv("date,views\n20261128,3")).toThrow(/unexpected reach report columns/);
  });

  it("re-reads recent days and never asks before the publish day", () => {
    expect(dailyRange("2026-11-20T10:00:00Z", null, "2026-12-02")).toEqual({ start: "2026-11-20", end: "2026-12-02" });
    expect(dailyRange("2026-11-20T10:00:00Z", "2026-12-01", "2026-12-02")).toEqual({ start: "2026-11-28", end: "2026-12-02" });
    expect(dailyRange("2026-11-30T10:00:00Z", "2026-12-01", "2026-12-02")).toEqual({ start: "2026-11-30", end: "2026-12-02" });
    expect(dailyRange(null, null, "2026-12-02")).toBeNull();
  });
});

describe("the analytics sync", () => {
  let db: ReturnType<typeof openDatabase>;
  beforeEach(() => {
    const home = mkdtempSync(join(tmpdir(), "media-"));
    process.env.AVE_HOME = home;
    db = openDatabase(join(home, "studio.db"));
  });
  const deps = (fetchFn: FetchFn, allowed = true, now = "2026-12-02T09:00:00Z") =>
    ({ getDb: () => db, token: async () => "at", fetchFn, analyticsAllowed: async () => allowed, now: () => new Date(now) });

  it("brings in every video, its days, retention, traffic, search terms and reach", async () => {
    const google = fakeChannel();
    const id = createUpload(db, "london_christmas_lights", "r1", "/x.mp4", 10, { snippet: {}, status: {}, thumbnail: null, for_render: "r1" });
    finishUpload(db, id, { status: "done", youtubeId: "vidA" });
    const result = await runAnalyticsSync(deps(google.fetchFn));
    expect(result).toMatchObject({ ok: true, videos: 2, dailyRows: 3, reportsRead: 2, reachRows: 4, needsReconnect: false });

    const videos = channelVideoRows(db);
    expect(videos.map((v) => [v.youtubeId, v.project, v.vertical, v.durationSeconds])).toEqual([
      ["vidB", null, true, 32], ["vidA", "london_christmas_lights", false, 434],
    ]);
    expect(dailyOf(db, "vidA").map((d) => [d.day, d.views, d.averageViewPercentage])).toEqual([["2026-11-28", 80, 52], ["2026-11-29", 40, 55]]);
    expect(retentionOf(db, "vidA").map((r) => r.watchRatio)).toEqual([1, 0.45, 0.2]);
    expect(trafficOf(db, "vidA")[0]).toMatchObject({ source: "YT_SEARCH", views: 70 });
    expect(searchTermsOf(db, "vidA")[0]).toMatchObject({ term: "london christmas lights 2026", views: 50 });
    // the newer report's revision of 28 Nov wins
    expect(reachOf(db, "vidA").map((r) => [r.day, r.impressions, r.ctr])).toEqual([["2026-11-28", 1100, 0.06], ["2026-11-29", 500, 0.08]]);

    const totals = videoTotals(db).get("vidA")!;
    expect(totals.views).toBe(120);
    expect(totals.viewedPct).toBeCloseTo((52 * 80 + 55 * 40) / 120);
    expect(totals.ctr).toBeCloseTo((1100 * 0.06 + 500 * 0.08) / 1600);
    expect(google.state.calls.filter((c) => c === "POST jobs")).toHaveLength(1);
  });

  it("on the next sync re-reads only recent days, keeps the job, and reads each report once", async () => {
    const google = fakeChannel();
    await runAnalyticsSync(deps(google.fetchFn));
    google.state.calls.length = 0;
    const second = await runAnalyticsSync(deps(google.fetchFn, true, "2026-12-02T15:00:00Z"));
    expect(second).toMatchObject({ ok: true, reportsRead: 0 });
    const daily = google.state.calls.filter((c) => c.includes("dimensions=day"));
    expect(daily.every((c) => c.includes("startDate=2026-11-2"))).toBe(true); // from the last day minus 3 (bounded by publish day)
    expect(google.state.calls.some((c) => c.includes("elapsedVideoTimeRatio"))).toBe(false); // per-video readings: once a day
    expect(google.state.calls).not.toContain("POST jobs");
    expect(getState<string>(db, REACH_JOB_KEY)).toBe("job-1");
  });

  it("without the analytics permission, refreshes the videos and asks for a reconnect", async () => {
    const google = fakeChannel();
    const result = await runAnalyticsSync(deps(google.fetchFn, false));
    expect(result).toMatchObject({ ok: false, needsReconnect: true, videos: 2, dailyRows: 0 });
    expect(google.state.calls.some((c) => c.includes("/v2/reports") || c.includes("jobs"))).toBe(false);
    expect(channelVideoRows(db)).toHaveLength(2);
  });

  it("keeps going past one report's problem, and stops analytics when the API isn't enabled", async () => {
    const google = fakeChannel();
    google.state.searchTermsError = true;
    const partial = await runAnalyticsSync(deps(google.fetchFn));
    expect(partial.problems.map((p) => p.step)).toEqual(["search terms", "search terms"]);
    expect(retentionOf(db, "vidA")).toHaveLength(3); // the rest still came in

    const fresh = fakeChannel();
    fresh.state.dailyError = apiError(403, "accessNotConfigured", "YouTube Analytics API has not been used in project 123");
    const blocked = await runAnalyticsSync(deps(fresh.fetchFn));
    expect(blocked.problems[0].message).toMatch(/YouTube Analytics API isn't enabled.*APIs & Services/);
    expect(fresh.state.calls.filter((c) => c.includes("dimensions=day"))).toHaveLength(1); // not asked again for the next video
    // the Reporting API is separate: still asked (its reports were read by the sync above, on the same database)
    expect(fresh.state.calls.some((c) => c.includes("/reports"))).toBe(true);
    expect(blocked.problems.some((p) => p.step.startsWith("reach"))).toBe(false);
  });

  it("makes the reach job again when YouTube no longer has it", async () => {
    const google = fakeChannel();
    await runAnalyticsSync(deps(google.fetchFn));
    google.state.jobGone = true;
    const result = await runAnalyticsSync(deps(google.fetchFn, true, "2026-12-03T09:00:00Z"));
    expect(result.problems.at(-1)).toMatchObject({ step: "reach" });
    expect(getState(db, REACH_JOB_KEY)).toBeNull();
  });
});
