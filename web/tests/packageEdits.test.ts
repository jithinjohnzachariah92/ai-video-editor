import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { openDatabase } from "@/server/db/client";
import { uploads, ytVideos } from "@/server/db/schema";
import { ensureConversationOwner } from "@/server/agent/sessionStore";
import { changedLines, normaliseText, packageEdits, reviewPackageEdit } from "@/server/analytics/packageEdits";
import { insightToolHandlers } from "@/server/agent/studioTools";
import { conversation } from "@/server/agent/conversations";

describe("changes made on YouTube after approval", () => {
  let db: ReturnType<typeof openDatabase>;
  beforeEach(() => {
    db = openDatabase(join(mkdtempSync(join(tmpdir(), "studio-")), "studio.db"));
  });

  const upload = (project: string, youtubeId: string, title: string, description: string, status: "done" | "failed" = "done") =>
    db.insert(uploads).values({
      projectId: ensureConversationOwner(db, project), runId: `run-${Math.random()}`, status, filePath: "/x.mp4", totalBytes: 1,
      metadata: { snippet: { title, description }, status: {}, thumbnail: null, for_render: "r" }, youtubeId, finishedAt: "2026-11-28T14:23:09Z",
    }).run();
  const synced = (youtubeId: string, title: string, description: string) =>
    db.insert(ytVideos).values({ youtubeId, title, description, syncedAt: "2026-12-04T15:57:22Z", project: null }).run();

  it("finds a retitled video and the description lines that changed, ignoring what YouTube itself changes", () => {
    upload("london_christmas_lights", "uvU", "London Christmas Lights 2026: The Best Walking Route (With Maps)",
      "The whole route in one day.\r\nEvery stop has a map.  \n\n\n\nSave this video for your London trip!\n#london");
    synced("uvU", "London Christmas Lights 2026: The Best ASMR Walk (With Route Map)",
      "The whole route in one day.\nEvery stop has a map.\n\nSave this video for your London trip!");
    upload("london_family_day_vlog", "F1r", "I Took My Family to London", "Spoken mostly in <Malayalam>.\n");
    synced("F1r", "I Took My Family  to London", "Spoken mostly in Malayalam.");

    const edits = packageEdits(db);
    expect(edits.map((e) => [e.project, e.field])).toEqual([["london_christmas_lights", "title"], ["london_christmas_lights", "description"]]);
    expect(edits[0]).toMatchObject({ approved: "London Christmas Lights 2026: The Best Walking Route (With Maps)", posted: "London Christmas Lights 2026: The Best ASMR Walk (With Route Map)" });
    expect(edits[1]).toMatchObject({ removedLines: ["#london"], addedLines: [] });
  });

  it("uses the newest finished upload of a video, and skips videos the sync hasn't seen", () => {
    upload("bond", "Zw", "Old approved title", "d");
    upload("bond", "Zw", "New approved title", "d");
    upload("bond", "Zw", "A failed attempt", "d", "failed");
    synced("Zw", "New approved title", "d");
    upload("unsynced", "Xx", "Title", "d");
    expect(packageEdits(db)).toEqual([]);
  });

  it("a reviewed edit drops off the new list until the creator changes it again", () => {
    upload("bond", "Zw", "Bond Street Christmas Lights | London at Night", "d");
    synced("Zw", "If you love Christmas, you need to see this London street", "d");
    expect(reviewPackageEdit(db, "Zw", "title", "learned", "Shorts titles: a curiosity hook, not a place list")).toBe(true);
    expect(packageEdits(db, { unreviewedOnly: true })).toEqual([]);
    expect(packageEdits(db)[0].review).toEqual({ outcome: "learned", note: "Shorts titles: a curiosity hook, not a place list" });
    db.update(ytVideos).set({ title: "Another rewrite" }).run();
    expect(packageEdits(db, { unreviewedOnly: true })).toHaveLength(1);
    expect(reviewPackageEdit(db, "nope", "title", "one_off")).toBe(false);
  });

  it("the agent's tools list new edits compactly and record the answer", async () => {
    upload("bond", "Zw", "Bond Street Christmas Lights", "line one\nline two");
    synced("Zw", "If you love Christmas, see this street", "line one\nline two, rewritten");
    const h = insightToolHandlers(conversation("bond", "youtube"), {
      getDb: () => db, fetchFn: fetch, search: async () => { throw new Error("unused"); }, chart: async () => { throw new Error("unused"); },
    });
    const listed = JSON.parse((await h.creator_edits({})).content[0].text);
    expect(listed.edits).toEqual([
      { youtube_id: "Zw", project: "bond", field: "title", uploaded: "2026-11-28", approved: "Bond Street Christmas Lights", posted: "If you love Christmas, see this street" },
      { youtube_id: "Zw", project: "bond", field: "description", uploaded: "2026-11-28", removed_lines: ["line two"], added_lines: ["line two, rewritten"] },
    ]);
    await h.review_creator_edit({ youtube_id: "Zw", field: "title", outcome: "one_off" });
    const after = JSON.parse((await h.creator_edits({})).content[0].text);
    expect(after.edits.map((e: { field: string }) => e.field)).toEqual(["description"]);
  });

  it("normalises only what YouTube changes", () => {
    expect(normaliseText("title", "  A   title ")).toBe("A title");
    expect(normaliseText("description", "a  \r\n\r\n\r\n\r\nb <x>")).toBe("a\n\nb x");
    expect(changedLines("a\nb\nc", "a\nc\nd")).toEqual({ removed: ["b"], added: ["d"] });
  });
});
