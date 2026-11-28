import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { ideaBrief, suggestMessage } from "@/lib/ideas";
import { studioContext } from "@/server/agent/agentEnvironment";
import { listFootageFolders, loadIdeas } from "@/server/ideas/ideas";
import { IDEAS_SPACE, assertConversationName, assertProjectName } from "@/server/workspace/projectNames";
import { listProjects } from "@/server/workspace/projects";

const write = (file: string, data: string | Buffer) => {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, data);
};

const idea = {
  id: "lights_route", title: "The whole route", kind: "long", format: "landscape", length_s: 480, folder: "lights",
  pitch: "One walk.", evidence: ["185 clips"], brief: "Make the route video.", shorts: ["Covent Garden in 30 s"],
};

describe("ideas", () => {
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "media-"));
    process.env.AVE_HOME = home;
  });

  it("loads saved ideas and skips malformed ones", async () => {
    write(join(home, "projects/_ideas/ideas.json"), JSON.stringify({
      saved_at: "2026-11-26T20:00:00Z", vision: "family day out",
      ideas: [idea, { id: "bad", kind: "podcast", format: "landscape" }],
    }));
    const set = await loadIdeas();
    expect(set?.vision).toBe("family day out");
    expect(set?.ideas).toEqual([{
      id: "lights_route", title: "The whole route", kind: "long", format: "landscape", lengthSeconds: 480,
      folder: "lights", pitch: "One walk.", evidence: ["185 clips"], brief: "Make the route video.", shorts: ["Covent Garden in 30 s"],
    }]);
    expect(await listProjects()).toEqual([]);            // the Ideas space is not a project
  });

  it("returns null without ideas", async () => {
    expect(await loadIdeas()).toBeNull();
  });

  it("lists footage folders with clips", async () => {
    write(join(home, "raw footage/lights/IMG_1.MOV"), Buffer.alloc(100));
    write(join(home, "raw footage/lights/IMG_2.mp4"), Buffer.alloc(50));
    write(join(home, "raw footage/lights/notes.txt"), "x");
    write(join(home, "raw footage/empty/readme.md"), "x");
    write(join(home, "_working/_shared/scans/lights/clips.json"), "[]");
    expect(await listFootageFolders()).toEqual([{ name: "lights", clips: 2, bytes: 150, scanned: true }]);
  });

  it("builds the messages", () => {
    expect(suggestMessage(["lights"], "  cosy vlog ")).toContain("raw footage/lights");
    expect(suggestMessage(["lights"], "  cosy vlog ")).toContain("My vision / plan: cosy vlog");
    expect(suggestMessage([], "")).toContain("all of raw footage");
    const brief = ideaBrief({ ...idea, lengthSeconds: 480, kind: "long", format: "landscape" } as never);
    expect(brief).toMatch(/^Make the route video\./);
    expect(brief).toContain("Shorts to propose afterwards: Covent Garden in 30 s");
  });

  it("accepts the Ideas space only where a conversation is allowed", () => {
    expect(assertConversationName(IDEAS_SPACE)).toBe(IDEAS_SPACE);
    expect(() => assertProjectName(IDEAS_SPACE)).toThrow();
    expect(() => assertConversationName("_other")).toThrow();
    expect(studioContext({ owner: IDEAS_SPACE, scope: "edit" })).toContain("Ideas space");
    expect(studioContext({ owner: "reel", scope: "edit" })).toContain('project "reel"');
  });
});
