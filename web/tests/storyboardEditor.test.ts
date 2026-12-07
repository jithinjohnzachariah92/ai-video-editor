import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { applyHandEdit, assignmentArgs, loadStoryboardView, shotRows, toolkitArgs } from "@/server/workspace/storyboardEditor";
import type { ToolkitRunner } from "@/server/workspace/toolkit";

describe("storyboard editor", () => {
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "media-"));
    process.env.AVE_HOME = home;
    mkdirSync(join(home, "projects/reel"), { recursive: true });
    writeFileSync(join(home, "projects/reel/storyboard.json"), JSON.stringify({
      format: "vertical",
      shots: [
        { clip: "a.mov", in: 1, dur: 2, text: [{ text: "Hook", style: "title", y: 30 }] },
        { route: { to: "Soho" }, dur: 3 },
        { clip: "b.mov", dur: 3, speed: 1.5 },
      ],
    }));
  });

  it("lays shots out on the timeline with their text", () => {
    const { rows, total } = shotRows(JSON.parse(readFileSync(join(home, "projects/reel/storyboard.json"), "utf8")).shots);
    expect(rows.map((r) => [r.number, r.kind, r.source, r.start])).toEqual([[1, "clip", "a.mov", 0], [2, "map", "Map: to Soho", 2], [3, "clip", "b.mov", 5]]);
    expect(rows[0].text).toEqual([{ text: "Hook", style: "title", y: 30 }]);
    expect(total).toBe(7);
  });

  it("adds each shot's picture from the toolkit, and still shows the storyboard when pictures fail", async () => {
    const run: ToolkitRunner = async (args) => {
      expect(args).toEqual(["shot-thumbs", "reel"]);
      return { code: 0, stderr: "", stdout: JSON.stringify({ shots: [{ shot: 1, path: join(home, "_working/reel/shot_thumbs/x.jpg") }, { shot: 2, path: null }] }) };
    };
    const view = await loadStoryboardView("reel", run);
    expect(view.shots[0].thumbnail).toBe("/api/media?path=_working%2Freel%2Fshot_thumbs%2Fx.jpg");
    expect(view.shots[1].thumbnail).toBeNull();
    const failing = await loadStoryboardView("reel", async () => ({ code: 1, stdout: "", stderr: "boom" }));
    expect(failing.shots).toHaveLength(3);
  });

  it("turns hand edits into toolkit commands, keeping text as text", () => {
    expect(assignmentArgs({ dur: 2.5, "text.0.text": "12", mute: true })).toEqual(["dur=2.5", 'text.0.text="12"', "mute=true"]);
    expect(toolkitArgs("reel", { kind: "set", shots: "3", fields: { dur: 2 } })).toEqual(["storyboard", "reel", "set", "3", "dur=2"]);
    expect(toolkitArgs("reel", { kind: "move", from: 3, to: 1 })).toEqual(["storyboard", "reel", "move", "3", "1"]);
    expect(toolkitArgs("reel", { kind: "remove", shots: "2" })).toEqual(["storyboard", "reel", "remove", "2"]);
    expect(toolkitArgs("reel", { kind: "set", shots: "1", fields: { route: "x" } })).toMatch(/can't be edited here/);
  });

  it("logs saved edits for the agent, and passes on the toolkit's reasons when it refuses", async () => {
    const ok: ToolkitRunner = async () => ({ code: 0, stdout: "saved", stderr: "" });
    expect(await applyHandEdit("reel", { kind: "set", shots: "1", fields: { "text.0.y": 70 } }, ok)).toEqual([]);
    const log = readFileSync(join(home, "projects/reel/hand_edits.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(log[0].command).toBe("bin/ave storyboard reel set 1 text.0.y=70");
    const refused: ToolkitRunner = async () => ({ code: 1, stdout: "", stderr: "storyboard: not saved, the result has problems:\n- shot 1: \"dur\" must be a number > 0 (got 0)" });
    expect(await applyHandEdit("reel", { kind: "set", shots: "1", fields: { dur: 0 } }, refused)).toEqual(['shot 1: "dur" must be a number > 0 (got 0)']);
  });
});
