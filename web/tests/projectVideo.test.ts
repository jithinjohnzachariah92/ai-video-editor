import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { linkVideo, projectVideo, upsertVideos } from "@/server/analytics/store";
import { openDatabase } from "@/server/db/client";

const video = (youtubeId: string, privacy: string) => ({
  youtubeId, title: youtubeId, description: "", publishedAt: "2026-12-01T10:00:00Z", durationSeconds: 30, vertical: true,
  privacy, publishAt: null, thumbnailUrl: null, viewCount: 1, likeCount: null, commentCount: null,
});

describe("the channel video that stands for a project", () => {
  let db: ReturnType<typeof openDatabase>;
  beforeEach(() => {
    db = openDatabase(join(mkdtempSync(join(tmpdir(), "studio-")), "studio.db"));
  });

  it("is the current upload only: an older public upload says nothing about a new one not synced yet", () => {
    upsertVideos(db, [video("old", "public")], new Map([["old", "tree"]]), "2026-12-10T00:00:00Z");
    expect(projectVideo(db, "tree", "new")).toBeUndefined();
    upsertVideos(db, [video("new", "private")], new Map([["new", "tree"]]), "2026-12-18T00:00:00Z");
    expect(projectVideo(db, "tree", "new")?.privacy).toBe("private");
  });

  it("is the newest linked video when nothing was uploaded by the studio (a short posted from the app)", () => {
    upsertVideos(db, [video("app_short", "public")], new Map(), "2026-12-10T00:00:00Z");
    linkVideo(db, "app_short", "bond");
    expect(projectVideo(db, "bond", null)?.youtubeId).toBe("app_short");
    expect(projectVideo(db, "nothing", null)).toBeUndefined();
  });
});
