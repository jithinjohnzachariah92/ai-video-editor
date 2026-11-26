import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";

import { openDatabase } from "@/server/db/client";
import { approvals, projects, renders, videos } from "@/server/db/schema";

describe("studio database", () => {
  it("creates every table from the migrations and enforces relations", () => {
    const db = openDatabase(join(mkdtempSync(join(tmpdir(), "db-")), "studio.db"));
    const [project] = db.insert(projects).values({ name: "reel" }).returning().all();
    expect(project.status).toBe("active");
    expect(project.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const [video] = db.insert(videos).values({ projectId: project.id, kind: "reel", format: "vertical" }).returning().all();
    db.insert(renders).values({ videoId: video.id, runId: "r1", path: "/x.mp4", manifest: { techniques: { hook: true } } }).run();
    db.insert(approvals).values({ projectId: project.id, gate: "storyboard" }).run();
    expect(db.select().from(renders).where(eq(renders.videoId, video.id)).all()[0].manifest).toEqual({ techniques: { hook: true } });
    expect(() => db.insert(videos).values({ projectId: 999, kind: "short", format: "vertical" }).run()).toThrow();
  });

  it("can be opened twice (migrations are idempotent)", () => {
    const file = join(mkdtempSync(join(tmpdir(), "db-")), "studio.db");
    openDatabase(file);
    expect(() => openDatabase(file)).not.toThrow();
  });
});
