import { describe, expect, it } from "vitest";

import { rangeFrom } from "@/lib/platformRange";

const NOW = Date.parse("2026-12-17T12:00:00Z");

describe("rangeFrom", () => {
  it("defaults to the last 28 days, today included", () => {
    expect(rangeFrom({}, null, NOW)).toEqual({ from: "2026-11-20", to: "2026-12-17" });
  });
  it("takes ?days, ?from&to and ?all", () => {
    expect(rangeFrom({ days: "7" }, null, NOW)).toEqual({ from: "2026-12-11", to: "2026-12-17" });
    expect(rangeFrom({ from: "2026-12-01", to: "2026-12-05" }, null, NOW)).toEqual({ from: "2026-12-01", to: "2026-12-05" });
    expect(rangeFrom({ all: "1" }, "2026-11-26", NOW)).toEqual({ from: "2026-11-26", to: "2026-12-17" });
  });
  it("ignores a malformed or backwards period", () => {
    expect(rangeFrom({ from: "2026-12-05", to: "2026-12-01" }, null, NOW).to).toBe("2026-12-17");
    expect(rangeFrom({ from: "yesterday", to: "2026-12-01" }, null, NOW).from).toBe("2026-11-20");
    expect(rangeFrom({ days: "-3" }, null, NOW).from).toBe("2026-11-20");
  });
});
