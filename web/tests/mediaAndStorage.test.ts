import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { openDatabase } from "@/server/db/client";
import { mediaResponse, parseRange, resolveMediaPath, toMediaUrl } from "@/server/media/mediaFiles";
import { applyStorageAction, projectStatuses } from "@/server/storage/projectStorage";
import { isValidProjectName } from "@/server/workspace/projectNames";

describe("resolveMediaPath", () => {
  const home = "/media";
  it("serves export, projects and _working files", () => {
    expect(resolveMediaPath("export/reel.mp4", home)).toBe("/media/export/reel.mp4");
    expect(resolveMediaPath("_working/_shared/scans/lights/sheet_01.jpg", home)).toBe("/media/_working/_shared/scans/lights/sheet_01.jpg");
  });
  it("refuses anything else, including traversal", () => {
    expect(resolveMediaPath("raw footage/IMG_1.mov", home)).toBeNull();
    expect(resolveMediaPath("export/../../etc/passwd", home)).toBeNull();
    expect(resolveMediaPath("/etc/passwd", home)).toBeNull();
    expect(resolveMediaPath("", home)).toBeNull();
  });
  it("builds URLs for files inside the workspace only", () => {
    expect(toMediaUrl("/media/export/a b.mp4", "/media")).toBe("/api/media?path=export%2Fa%20b.mp4");
    expect(toMediaUrl("/elsewhere/x.mp4", "/media")).toBeNull();
  });
});

describe("parseRange", () => {
  it("handles open, closed and suffix ranges", () => {
    expect(parseRange("bytes=0-99", 1000)).toEqual({ start: 0, end: 99 });
    expect(parseRange("bytes=900-", 1000)).toEqual({ start: 900, end: 999 });
    expect(parseRange("bytes=-100", 1000)).toEqual({ start: 900, end: 999 });
    expect(parseRange("bytes=2000-", 1000)).toBeNull();
    expect(parseRange(null, 1000)).toBeNull();
  });
});

describe("mediaResponse", () => {
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "media-"));
    process.env.AVE_HOME = home;
    mkdirSync(join(home, "export"));
    writeFileSync(join(home, "export/clip.mp4"), Buffer.from("0123456789"));
  });
  it("returns the whole file or a byte range", async () => {
    const full = await mediaResponse("export/clip.mp4", null);
    expect(full.status).toBe(200);
    expect(full.headers.get("content-type")).toBe("video/mp4");
    expect(await full.text()).toBe("0123456789");
    const part = await mediaResponse("export/clip.mp4", "bytes=2-4");
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toBe("bytes 2-4/10");
    expect(await part.text()).toBe("234");
  });
  it("404s for missing or disallowed files and 416s for bad ranges", async () => {
    expect((await mediaResponse("export/missing.mp4", null)).status).toBe(404);
    expect((await mediaResponse("models/ggml-small.bin", null)).status).toBe(404);
    expect((await mediaResponse("export/clip.mp4", "bytes=50-")).status).toBe(416);
  });
});

describe("project names", () => {
  it("accepts folder-safe names only", () => {
    expect(isValidProjectName("bond_street-reel.v2")).toBe(true);
    for (const bad of ["", "_shared", ".hidden", "../etc", "a/b", "a..b", "x".repeat(81)]) expect(isValidProjectName(bad)).toBe(false);
  });
});

describe("storage actions", () => {
  it("clears and archives only the project's working files", async () => {
    const home = mkdtempSync(join(tmpdir(), "media-"));
    process.env.AVE_HOME = home;
    mkdirSync(join(home, "_working/reel/render"), { recursive: true });
    writeFileSync(join(home, "_working/reel/render/seg.mp4"), Buffer.alloc(4096));
    mkdirSync(join(home, "projects/reel"), { recursive: true });
    writeFileSync(join(home, "projects/reel/storyboard.json"), "{}");
    mkdirSync(join(home, "_working/other"), { recursive: true });
    const db = openDatabase(join(home, "studio.db"));

    const result = await applyStorageAction(db, "reel", "archive");
    expect(result).toEqual({ action: "archive", freedBytes: 4096 });
    expect(existsSync(join(home, "_working/reel"))).toBe(false);
    expect(existsSync(join(home, "_working/other"))).toBe(true);
    expect(existsSync(join(home, "projects/reel/storyboard.json"))).toBe(true);
    expect(projectStatuses(db).get("reel")).toBe("archived");
    await applyStorageAction(db, "reel", "unarchive");
    expect(projectStatuses(db).get("reel")).toBe("active");
    await expect(applyStorageAction(db, "../x", "clear")).rejects.toThrow(/valid project name/);
  });
});
