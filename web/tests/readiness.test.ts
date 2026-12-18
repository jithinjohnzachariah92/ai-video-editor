import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { openDatabase } from "@/server/db/client";
import { approve } from "@/server/publishing/publishApproval";
import { loadProject } from "@/server/workspace/projects";
import { readPackage, type ToolkitRunner } from "@/server/youtube/packageFiles";
import { checkReadiness } from "@/server/youtube/readiness";

const write = (file: string, data: string) => {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, data);
};

describe("upload readiness", () => {
  let home: string;
  let db: ReturnType<typeof openDatabase>;
  const okToolkit: ToolkitRunner = async () => ({ code: 0, stderr: "", stdout: JSON.stringify({ snippet: { title: "T" }, status: { privacyStatus: "private" }, thumbnail: null, for_render: "r1" }) });
  const badToolkit: ToolkitRunner = async () => ({ code: 1, stdout: "", stderr: "can't build the upload:\n- upload london_christmas_lights first (the description links to it), or remove the link" });

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "media-"));
    process.env.AVE_HOME = home;
    db = openDatabase(join(home, "studio.db"));
    write(join(home, "projects/reel/storyboard.json"), JSON.stringify({ format: "vertical", shots: [] }));
    write(join(home, "export/reel.mp4"), "video");
    write(join(home, "projects/reel/renders/r1.manifest.json"), JSON.stringify({
      run_id: "r1", purpose: "final", rendered_at: "2099-01-01T00:00:00Z",
      output: { path: join(home, "export/reel.mp4"), resolution: "2160x3840", is_4k: true },
    }));
  });

  const check = async (run: ToolkitRunner = okToolkit, connected = true) =>
    checkReadiness((await loadProject("reel"))!, { db, connected, allProjects: ["reel"], run });

  it("lists every missing step until both approvals are in", async () => {
    let r = await check(okToolkit, false);
    expect(r.blockers).toEqual(expect.arrayContaining([
      "Connect YouTube first (YouTube account page).", "Approve the final render for YouTube first.",
      "There's no package yet: ask the agent to prepare one.",
    ]));
    approve(db, "reel", "publish", "r1");
    write(join(home, "projects/reel/package.json"), JSON.stringify({ title: "T", for_render: "r0" }));
    r = await check();
    expect(r.blockers).toEqual(["The package was written for an older render: ask the agent to update it."]);
    expect(r.metadata).toBeNull(); // never built from a package for another render

    write(join(home, "projects/reel/package.json"), JSON.stringify({ title: "T", for_render: "r1" }));
    r = await check();
    expect(r.blockers).toEqual(["Approve the package."]);
    approve(db, "reel", "package", r.packageSubject!);
    r = await check();
    expect(r.blockers).toEqual([]);
    expect(r.metadata?.status).toEqual({ privacyStatus: "private" });

    write(join(home, "projects/reel/package.json"), JSON.stringify({ title: "Edited", for_render: "r1" }));
    r = await check();
    expect(r.packageApproved).toBe(false);                     // an edit after approval needs approving again
    expect(r.packageSubject).toBe(`r1:${readPackage("reel")!.hash}`);
  });

  it("passes on the toolkit's reasons (e.g. upload the long video first)", async () => {
    approve(db, "reel", "publish", "r1");
    write(join(home, "projects/reel/package.json"), JSON.stringify({ title: "T", for_render: "r1" }));
    const r = await check(badToolkit);
    expect(r.problems).toEqual(["upload london_christmas_lights first (the description links to it), or remove the link"]);
    expect(r.blockers).toContain(r.problems[0]);
  });
});
