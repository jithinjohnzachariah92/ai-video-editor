import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { projectStage, type StageInput } from "@/lib/projectStage";
import { openDatabase } from "@/server/db/client";
import { approveForPublishing, approvedRunId, withdrawApproval } from "@/server/publishing/publishApproval";
import { stageProjects } from "@/server/workspace/projectStages";
import { listProjects } from "@/server/workspace/projects";

const base: StageInput = {
  purpose: "video", lastRender: { runId: "r2", renderedAt: "2026-11-27T10:00:00Z", is4k: true },
  renderingNow: false, approvedRunId: null, storyboardChangedAt: "2026-11-27T09:00:00Z", hasLegacyExport: false,
};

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
});
