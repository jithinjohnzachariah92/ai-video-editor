import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { conversation, editConversation } from "@/server/agent/conversations";
import { insightToolHandlers, studioToolIds } from "@/server/agent/studioTools";
import { readProjectTraits } from "@/server/analytics/intelligence";
import { musicChart, readSoundPlan, saveSoundPlan, soundPlanProblems } from "@/server/analytics/music";
import { upsertVideos, videoRow } from "@/server/analytics/store";
import { openDatabase } from "@/server/db/client";
import { listProjects } from "@/server/workspace/projects";
import { uploadedRunOf } from "@/server/workspace/projectStages";
import type { FetchFn } from "@/server/youtube/googleAuth";
import { appVersion, linkCandidates, LinkRefused, linkPostedVideo } from "@/server/youtube/appPost";

const plan = { title: "Song", artist: "Artist", bpm: 104, beatsPerCut: 2, section: "the chorus from 0:45", why: "trending on Shorts this week (source)", source: "research" as const };
const video = (youtubeId: string, over: Partial<Parameters<typeof upsertVideos>[1][number]> = {}) => ({
  youtubeId, title: youtubeId, description: "", publishedAt: "2026-12-02T10:00:00Z", durationSeconds: 31, vertical: true,
  privacy: "public", publishAt: null, thumbnailUrl: null, viewCount: 1, likeCount: null, commentCount: null, ...over,
});

describe("trending sounds for shorts", () => {
  let db: ReturnType<typeof openDatabase>;
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "media-"));
    process.env.AVE_HOME = home;
    mkdirSync(join(home, "projects/bond"), { recursive: true });
    db = openDatabase(join(home, "studio.db"));
  });

  it("reads YouTube's popular music chart for a region, cached a day", async () => {
    const calls: string[] = [];
    const fetchFn: FetchFn = async (input) => {
      calls.push(String(input));
      return new Response(JSON.stringify({ items: [{ id: "m1", snippet: { title: "Hit", channelTitle: "Label", publishedAt: "2026-11-01T00:00:00Z" }, statistics: { viewCount: "5000000" }, contentDetails: { duration: "PT3M10S" } }] }));
    };
    const deps = { token: async () => "at", fetchFn, now: () => new Date("2026-12-02T12:00:00Z") };
    const chart = await musicChart(db, "gb", deps);
    expect(chart.songs[0]).toMatchObject({ rank: 1, title: "Hit", views: 5000000, durationSeconds: 190, url: "https://www.youtube.com/watch?v=m1" });
    expect(calls[0]).toContain("chart=mostPopular&videoCategoryId=10&regionCode=GB");
    expect((await musicChart(db, "GB", deps)).cached).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("validates and saves a sound plan, recording where the short's music comes from", async () => {
    expect(soundPlanProblems({ ...plan, bpm: 300, url: "http://x" })).toEqual(["bpm must be a number between 40 and 220", "url must be an https link"]);
    expect(saveSoundPlan("bond", { ...plan, section: "" })).toEqual(["say which part of the song to use (section)"]);
    const h = insightToolHandlers(editConversation("bond"), { getDb: () => db, fetchFn: fetch, search: async () => { throw new Error("x"); }, chart: async () => { throw new Error("offline"); } });
    const saved = await h.save_sound_plan(plan);
    expect(saved.content[0].text).toContain("bin/ave tempo bond --bpm 104 --beats 2");
    expect(readSoundPlan("bond")).toMatchObject({ title: "Song", bpm: 104 });
    expect(readProjectTraits("bond")).toEqual({ music_source: "trending sound (app)" });
    expect(await h.trending_music({})).toMatchObject({ isError: true });
  });

  it("chooses the sound in the project chat, not the YouTube chat or Ideas", () => {
    expect(studioToolIds(editConversation("bond"))).toContain("mcp__studio__save_sound_plan");
    expect(studioToolIds(conversation("bond", "youtube"))).not.toContain("mcp__studio__save_sound_plan");
    expect(studioToolIds(conversation("bond", "youtube"))).toContain("mcp__studio__trending_music");
    expect(studioToolIds(editConversation("_ideas"))).not.toContain("mcp__studio__save_sound_plan");
  });
});

describe("posting from the app and linking back", () => {
  let db: ReturnType<typeof openDatabase>;
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "media-"));
    process.env.AVE_HOME = home;
    db = openDatabase(join(home, "studio.db"));
  });

  const makeProject = () => {
    const dir = join(home, "projects/bond");
    mkdirSync(join(dir, "renders"), { recursive: true });
    writeFileSync(join(dir, "storyboard.json"), JSON.stringify({ name: "bond", format: "vertical", shots: [] }));
    writeFileSync(join(dir, "renders/r1.manifest.json"), JSON.stringify({ run_id: "r1", purpose: "final", rendered_at: "2026-12-01T09:00:00Z", output: { duration: 31 } }));
    // an app version's manifest that strayed into renders/ is still never taken for the video
    writeFileSync(join(dir, "renders/r2.manifest.json"), JSON.stringify({ run_id: "r2", purpose: "app", rendered_at: "2026-12-02T09:00:00Z", output: { duration: 31 } }));
    mkdirSync(join(home, "export"), { recursive: true });
    writeFileSync(join(home, "export/bond.app.mp4"), "x");
    utimesSync(join(home, "export/bond.app.mp4"), new Date("2026-12-02T08:00:00Z"), new Date("2026-12-02T08:00:00Z"));
    mkdirSync(join(home, "_working/bond/app"), { recursive: true });
    writeFileSync(join(home, "_working/bond/app/r2.manifest.json"), JSON.stringify({ purpose: "app", output: { duration: 30.5 } }));
  };

  it("finds the app version and suggests the posted short, same length first", () => {
    makeProject();
    const app = appVersion("bond")!;
    expect(app).toMatchObject({ durationSeconds: 30.5, madeAt: "2026-12-02T08:00:00.000Z" });
    upsertVideos(db, [
      video("longOne", { vertical: false, durationSeconds: 600 }),          // not a short
      video("before", { publishedAt: "2026-11-20T10:00:00Z" }),             // posted before the app version existed
      video("other", { durationSeconds: 58 }),
      video("match", { durationSeconds: 31, publishedAt: "2026-12-02T09:00:00Z" }),
      video("taken", { durationSeconds: 31 }),
    ], new Map([["taken", "another_project"]]), "x");
    expect(linkCandidates(db, "bond", app).map((v) => v.youtubeId)).toEqual(["match", "other"]);
  });

  it("links (never stealing another project's video), and a linked short counts as on YouTube", async () => {
    makeProject();
    upsertVideos(db, [video("match"), video("taken")], new Map([["taken", "another_project"]]), "x");
    expect(() => linkPostedVideo(db, "bond", "taken", true)).toThrow(LinkRefused);
    expect(() => linkPostedVideo(db, "bond", "missing", true)).toThrow(/sync analytics first/);
    const [project] = await listProjects();
    expect(project.lastRender?.runId).toBe("r1"); // the app manifest is never the final render
    expect(uploadedRunOf(db, project)).toBeNull();
    linkPostedVideo(db, "bond", "match", true);
    expect(videoRow(db, "match")?.project).toBe("bond");
    expect(uploadedRunOf(db, project)).toBe("r1");
    linkPostedVideo(db, "bond", "taken", false); // unlinking someone else's video does nothing
    expect(videoRow(db, "taken")?.project).toBe("another_project");
    linkPostedVideo(db, "bond", "match", false);
    expect(uploadedRunOf(db, project)).toBeNull();
  });
});
