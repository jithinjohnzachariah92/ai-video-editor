import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { hasYouTubePage, projectStage, youTubeAction, youTubePagePath, type StageInput } from "@/lib/projectStage";
import { openDatabase } from "@/server/db/client";
import { approveForPublishing, approvedRunId, withdrawApproval } from "@/server/publishing/publishApproval";
import { stageProjects } from "@/server/workspace/projectStages";
import { createUpload, finishUpload, updateUpload } from "@/server/youtube/uploadStore";
import { listProjects } from "@/server/workspace/projects";

const base: StageInput = {
  purpose: "video", lastRender: { runId: "r2", renderedAt: "2026-11-27T10:00:00Z", is4k: true },
  renderingNow: false, approvedRunId: null, storyboardChangedAt: "2026-11-27T09:00:00Z", hasLegacyExport: false,
};

describe("the YouTube page and its call to action", () => {
  it("exists only for approved or uploaded videos", () => {
    expect(["test", "draft", "legacy", "rendering", "rendered"].map((s) => hasYouTubePage(s as never))).toEqual([false, false, false, false, false]);
    expect(hasYouTubePage("ready")).toBe(true);
    expect(hasYouTubePage("uploaded")).toBe(true);
    expect(youTubeAction("rendered", null)).toBeNull();
    expect(youTubePagePath("bond street")).toBe("/projects/bond%20street/youtube");
  });

  it("says where the upload stands", () => {
    expect(youTubeAction("ready", null)).toEqual({ label: "Publish to YouTube", tone: "primary" });
    expect(youTubeAction("ready", { status: "uploading", bytesSent: 1, totalBytes: 4 })).toEqual({ label: "Uploading 25%", tone: "busy" });
    expect(youTubeAction("ready", { status: "failed", bytesSent: 1, totalBytes: 4 })?.tone).toBe("warn");
    expect(youTubeAction("ready", { status: "cancelled", bytesSent: 0, totalBytes: 4 })?.label).toBe("Publish to YouTube");
    expect(youTubeAction("uploaded", { status: "done", bytesSent: 4, totalBytes: 4, processing: "ready" })).toEqual({ label: "On YouTube", tone: "plain" });
  });
});

describe("project stage", () => {
  it("moves from draft to awaiting approval to ready", () => {
    expect(projectStage({ ...base, lastRender: null }).stage).toBe("draft");
    expect(projectStage({ ...base, lastRender: null, hasLegacyExport: true }).stage).toBe("legacy");
    expect(projectStage(base)).toEqual({ stage: "rendered", notes: [], canApprove: true });
    expect(projectStage({ ...base, approvedRunId: "r2" }).stage).toBe("ready");
  });

  it("needs approving again after a new render or an edit", () => {
    expect(projectStage({ ...base, approvedRunId: "r1" })).toMatchObject({ stage: "rendered", notes: ["approval_outdated"], canApprove: true });
    const edited = projectStage({ ...base, approvedRunId: "r2", storyboardChangedAt: "2026-11-27T11:00:00Z" });
    expect(edited).toMatchObject({ stage: "rendered", notes: ["edited_since_render"], canApprove: false });
  });

  it("never offers approval for tests, renders in progress or non-4K", () => {
    expect(projectStage({ ...base, purpose: "test" }).stage).toBe("test");
    expect(projectStage({ ...base, renderingNow: true }).stage).toBe("rendering");
    expect(projectStage({ ...base, lastRender: { ...base.lastRender!, is4k: false } })).toMatchObject({ canApprove: false, notes: ["not_4k"] });
  });
});

const write = (file: string, data: string) => {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, data);
};
const manifest = (runId: string, purpose: string, renderedAt: string) =>
  JSON.stringify({ run_id: runId, purpose, rendered_at: renderedAt, output: { resolution: "3840x2160", is_4k: true, duration: 60, path: "/x.mp4" } });

describe("projects by stage, from the files", () => {
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "media-"));
    process.env.AVE_HOME = home;
    const old = new Date("2026-11-27T08:00:00Z");
    for (const name of ["vlog", "trial", "oldie", "fresh"]) {
      write(join(home, "projects", name, "storyboard.json"), JSON.stringify({ name, format: "landscape", shots: [] }));
      utimesSync(join(home, "projects", name, "storyboard.json"), old, old);
    }
    write(join(home, "projects/vlog/renders/r1.manifest.json"), manifest("r1", "final", "2026-11-27T09:00:00Z"));
    write(join(home, "projects/vlog/renders/r0.manifest.json"), manifest("r0", "final", "2026-11-27T08:30:00Z"));
    write(join(home, "_working/vlog/tests/t1.manifest.json"), manifest("t1", "test", "2026-11-27T09:30:00Z"));
    write(join(home, "export/oldie.mp4"), "x");
    write(join(home, "projects/trial/project.json"), JSON.stringify({ purpose: "test" }));
  });

  it("separates tests and previews from final renders, and records approval", async () => {
    const db = openDatabase(join(home, "studio.db"));
    const stages = () => new Map(stageProjects(listProjectsSync, db).map((s) => [s.project.name, s.stage.stage]));
    const listProjectsSync = await listProjects();
    const vlog = listProjectsSync.find((p) => p.name === "vlog")!;
    expect(vlog).toMatchObject({ renders: 2, lastRender: { runId: "r1" }, lastTest: { runId: "t1", purpose: "test" } });
    expect(Object.fromEntries(stages())).toEqual({ vlog: "rendered", trial: "test", oldie: "legacy", fresh: "draft" });

    approveForPublishing(db, "vlog", "r1");
    expect(approvedRunId(db, "vlog")).toBe("r1");
    expect(stages().get("vlog")).toBe("ready");
    withdrawApproval(db, "vlog", "r1");
    expect(approvedRunId(db, "vlog")).toBeNull();
    expect(stages().get("vlog")).toBe("rendered");
  });

  it("counts only uploads of the current render", async () => {
    const db = openDatabase(join(home, "studio.db"));
    const all = await listProjects();
    const uploadOf = () => stageProjects(all, db).find((s) => s.project.name === "vlog")!.upload;
    const meta = { snippet: {}, status: {}, thumbnail: null, for_render: "r0" };
    finishUpload(db, createUpload(db, "vlog", "r0", "/x/r0.mp4", 100, meta), { status: "done", bytesSent: 100 });
    expect(uploadOf()).toBeNull(); // an older render's upload says nothing about r1
    const id = createUpload(db, "vlog", "r1", "/x/r1.mp4", 200, { ...meta, for_render: "r1" });
    updateUpload(db, id, { bytesSent: 50 });
    expect(uploadOf()).toEqual({ status: "uploading", bytesSent: 50, totalBytes: 200, processing: null, processingPercent: null, processingReason: null });
  });
});
