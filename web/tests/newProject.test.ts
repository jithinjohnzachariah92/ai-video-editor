import { describe, expect, it } from "vitest";

import { firstBrief, parseFootage } from "@/lib/newProject";

describe("first brief", () => {
  it("names the picked footage exactly, spaces included", () => {
    expect(firstBrief(["Family "], "Make a 30 s Short")).toBe(
      'Make a 30 s Short\n\n(Footage: "raw footage/Family ". Folder names are exact, spaces included.)');
    expect(firstBrief(["lights", "xmas tree"], "A reel")).toContain('"raw footage/lights", "raw footage/xmas tree"');
  });

  it("quotes names that would otherwise read ambiguously", () => {
    expect(firstBrief(['My "best" day'], "Go")).toContain('"raw footage/My \\"best\\" day"');
  });

  it("sends nothing without a brief, and the brief alone without footage", () => {
    expect(firstBrief(["lights"], "  ")).toBeNull();
    expect(firstBrief([], " Go ")).toBe("Go");
  });
});

describe("footage in a create request", () => {
  const known = new Set(["Family ", "lights"]);
  it("accepts known folder names, without duplicates, and nothing when absent", () => {
    expect(parseFootage(["lights", "Family ", "lights"], known)).toEqual({ footage: ["lights", "Family "] });
    expect(parseFootage(undefined, known)).toEqual({ footage: [] });
    expect(parseFootage([], known)).toEqual({ footage: [] });
  });

  it("refuses anything else, naming the unknown folder", () => {
    expect(parseFootage("lights", known)).toHaveProperty("error");
    expect(parseFootage(["lights", 1], known)).toHaveProperty("error");
    expect(parseFootage(["Family"], known)).toEqual({ error: 'No footage folder called "Family" in raw footage/' });
    expect(parseFootage(["../secrets"], known)).toHaveProperty("error");
  });
});
