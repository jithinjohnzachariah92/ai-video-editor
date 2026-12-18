import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { formatBytes, freeDiskBytes, groupFamilies, listProjects, loadShortProposals } from "@/server/workspace/projects";

const write = (file: string, data: string | Buffer) => {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, data);
};

describe("listProjects", () => {
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "media-"));
    process.env.AVE_HOME = home;
    write(join(home, "projects/reel/storyboard.json"), JSON.stringify({ name: "Bond St reel", format: "vertical", shots: [{}, {}] }));
    write(join(home, "projects/reel/renders/20261126T100000Z-aaaa.manifest.json"), JSON.stringify({
      run_id: "20261126T100000Z-aaaa", rendered_at: "2026-11-26T10:00:00Z",
      output: { resolution: "2160x3840", is_4k: true, duration: 30.5, path: "/x/reel.mp4",
        findings: [{ level: "fix", where: "shot 2", problem: "label under the Shorts player", suggestion: "move it up", command: "x" },
          { level: "odd", where: "whole video", problem: "quiet", suggestion: "check" }, "not a finding"] },
      techniques: { hook_text_in_first_1_5s: true },
    }));
    write(join(home, "_working/reel/render/seg/000.mp4"), Buffer.alloc(2048));
    write(join(home, "projects/_library/ignored/storyboard.json"), "{}");
    write(join(home, "projects/not_a_project/readme.txt"), "x");
  });

  it("lists real projects with their last render and working size", async () => {
    const projects = await listProjects();
    expect(projects.map((p) => p.name)).toEqual(["reel"]);
    expect(projects[0]).toMatchObject({
      title: "Bond St reel", format: "vertical", shotCount: 2, renders: 1, workingBytes: 2048,
      lastRender: { resolution: "2160x3840", is4k: true, durationSeconds: 30.5 },
      lastRun: null,
    });
    expect(projects[0].lastRender?.findings).toEqual([
      { level: "fix", where: "shot 2", problem: "label under the Shorts player", suggestion: "move it up" },
      { level: "warn", where: "whole video", problem: "quiet", suggestion: "check" },
    ]);
  });
});

describe("project families", () => {
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "media-"));
    process.env.AVE_HOME = home;
    write(join(home, "projects/lights/storyboard.json"), JSON.stringify({ format: "landscape", legs: [{ from: "a", to: "b" }], shots: [] }));
    write(join(home, "projects/lights/renders/r1.manifest.json"), JSON.stringify({
      run_id: "r1", rendered_at: "2026-11-26T10:00:00Z", output: {},
      chapters: [{ start: 0, title: "Intro" }, { start: 42.5, title: "Bankside" }],
    }));
    write(join(home, "projects/lights/shorts_proposals.json"), JSON.stringify({ parent: "lights", proposals: [
      { id: "reel_b", kind: "reel", legs: [0], title: "A → B", target_seconds: 29.2, reason: "4 scenes" },
      { kind: "story", title: "no id, skipped" },
    ] }));
    write(join(home, "projects/lights__reel_b/storyboard.json"), JSON.stringify({ format: "vertical", parent: "lights", kind: "short", short: { proposal: "reel_b" }, shots: [] }));
    write(join(home, "projects/mums_day/storyboard.json"), JSON.stringify({ format: "landscape", shots: [] }));
    write(join(home, "projects/mums_day/project.json"), JSON.stringify({ idea: "lights_route" }));      // new home of identity
    write(join(home, "projects/orphan_short/storyboard.json"), JSON.stringify({ format: "vertical", parent: "deleted_video", shots: [] }));
    write(join(home, "projects/other/storyboard.json"), JSON.stringify({ format: "vertical", shots: [] }));
  });

  it("reads parent, kind, route and chapters", async () => {
    const byName = new Map((await listProjects()).map((p) => [p.name, p]));
    expect(byName.get("lights")).toMatchObject({ kind: "video", parent: null, hasRoute: true,
      lastRender: { chapters: [{ start: 0, title: "Intro" }, { start: 42.5, title: "Bankside" }] } });
    expect(byName.get("lights__reel_b")).toMatchObject({ kind: "short", parent: "lights", hasRoute: false, shortProposal: "reel_b" });
    expect(byName.get("mums_day")).toMatchObject({ kind: "video", idea: "lights_route", shortProposal: null });
    // a vertical project is a short even when it wasn't cut from a long video
    expect(byName.get("other")).toMatchObject({ kind: "short", parent: null });
  });

  it("puts shorts under their long video and keeps orphans visible", async () => {
    const rows = groupFamilies(await listProjects()).map(({ project, depth }) => `${depth}:${project.name}`);
    expect(rows.indexOf("1:lights__reel_b")).toBe(rows.indexOf("0:lights") + 1);
    expect(rows).toContain("0:orphan_short");
    expect(rows).toHaveLength(5);
  });

  it("loads valid short proposals", async () => {
    expect(await loadShortProposals("lights")).toEqual([
      { id: "reel_b", kind: "reel", legs: [0], title: "A → B", targetSeconds: 29.2, reason: "4 scenes" },
    ]);
    expect(await loadShortProposals("other")).toEqual([]);
  });

  it("reports free disk space", async () => {
    expect(await freeDiskBytes()).toBeGreaterThan(0);
  });
});

describe("formatBytes", () => {
  it("uses readable units", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(3 * 1024 ** 3)).toBe("3.0 GB");
  });
});
