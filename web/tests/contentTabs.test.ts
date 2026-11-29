import { describe, expect, it } from "vitest";

import { contentTab, matchesFilter, matchesSearch, parseFilter, parseTab, stageFilter } from "@/lib/contentTabs";

describe("Content tabs", () => {
  it("files each project under what it is", () => {
    expect(contentTab({ kind: "video", stage: "ready", archived: false })).toBe("videos");
    expect(contentTab({ kind: "short", stage: "uploaded", archived: false })).toBe("shorts");
    expect(contentTab({ kind: "short", stage: "test", archived: false })).toBe("tests"); // a test short is a test
    expect(contentTab({ kind: "video", stage: "ready", archived: true })).toBe("archived"); // archived wins
  });

  it("filters by where a video stands", () => {
    expect(stageFilter("ready")).toBe("ready");
    expect(stageFilter("uploaded")).toBe("youtube");
    for (const stage of ["draft", "rendering", "rendered", "legacy"] as const) expect(stageFilter(stage)).toBe("progress");
    expect(matchesFilter("draft", "all")).toBe(true);
    expect(matchesFilter("draft", "ready")).toBe(false);
  });

  it("reads tabs and filters from the address, falling back on anything unknown", () => {
    expect(parseTab("shorts")).toBe("shorts");
    expect(parseTab("billing")).toBe("videos");
    expect(parseTab(undefined)).toBe("videos");
    expect(parseFilter("youtube")).toBe("youtube");
    expect(parseFilter("<script>")).toBe("all");
  });

  it("searches what the row shows, ignoring case and blanks", () => {
    expect(matchesSearch("LIGHTS", ["London Christmas Lights", null])).toBe(true);
    expect(matchesSearch("  ", ["anything"])).toBe(true);
    expect(matchesSearch("borough", ["London Christmas Lights", undefined])).toBe(false);
  });
});
