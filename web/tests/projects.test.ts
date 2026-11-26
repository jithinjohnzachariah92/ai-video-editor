import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { formatBytes, listProjects } from "@/server/workspace/projects";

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
      output: { resolution: "2160x3840", is_4k: true, duration: 30.5, path: "/x/reel.mp4" },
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
  });
});

describe("formatBytes", () => {
  it("uses readable units", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(3 * 1024 ** 3)).toBe("3.0 GB");
  });
});
