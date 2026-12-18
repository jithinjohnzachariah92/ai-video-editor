import { describe, expect, it } from "vitest";

import { contentTab, matchesFilter, matchesSearch, parseFilter, parseTab, statusFilter } from "@/lib/contentTabs";

describe("Content tabs", () => {
  it("files each project under what it is", () => {
    expect(contentTab({ kind: "video", stage: "ready", archived: false })).toBe("videos");
    expect(contentTab({ kind: "short", stage: "uploaded", archived: false })).toBe("shorts");
    expect(contentTab({ kind: "short", stage: "test", archived: false })).toBe("tests"); // a test short is a test
    expect(contentTab({ kind: "video", stage: "ready", archived: true })).toBe("archived"); // archived wins
  });

  it("filters by who the next step belongs to, every project in exactly one", () => {
    expect(statusFilter({ key: "review", needsYou: true })).toBe("needs");
    expect(statusFilter({ key: "answer", needsYou: true })).toBe("needs");
    expect(statusFilter({ key: "youtube", needsYou: false })).toBe("youtube");
    for (const key of ["working", "draft", "edited"] as const) expect(statusFilter({ key, needsYou: false })).toBe("progress");
    expect(matchesFilter({ key: "draft", needsYou: false }, "all")).toBe(true);
    expect(matchesFilter({ key: "draft", needsYou: false }, "needs")).toBe(false);
  });

  it("reads tabs and filters from the address, falling back on anything unknown", () => {
    expect(parseTab("shorts")).toBe("shorts");
    expect(parseTab("billing")).toBe("videos");
    expect(parseTab(undefined)).toBe("videos");
    expect(parseFilter("youtube")).toBe("youtube");
    expect(parseFilter("needs")).toBe("needs");
    expect(parseFilter("ready")).toBe("needs"); // an old "Ready to publish" bookmark keeps its meaning
    expect(parseFilter("<script>")).toBe("all");
  });

  it("searches what the row shows, ignoring case and blanks", () => {
    expect(matchesSearch("LIGHTS", ["London Christmas Lights", null])).toBe(true);
    expect(matchesSearch("  ", ["anything"])).toBe(true);
    expect(matchesSearch("borough", ["London Christmas Lights", undefined])).toBe(false);
  });
});
