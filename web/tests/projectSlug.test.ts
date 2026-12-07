import { describe, expect, it } from "vitest";

import { projectSlug } from "@/lib/projectSlug";
import { isValidProjectName } from "@/server/workspace/projectNames";

describe("project names from what the creator types", () => {
  it("turns any name into a valid folder name", () => {
    expect(projectSlug("Bond Street reel")).toBe("bond_street_reel");
    expect(projectSlug("  Fish & Chips — Borough Market! ")).toBe("fish_and_chips_borough_market");
    expect(projectSlug("Café crème")).toBe("cafe_creme");
    expect(projectSlug("ലണ്ടൻ")).toBe("video");
    for (const name of ["Bond Street reel", "x".repeat(200), "__hidden", "..", "ലണ്ടൻ vlog 2026"]) {
      expect(isValidProjectName(projectSlug(name))).toBe(true);
    }
  });
});
