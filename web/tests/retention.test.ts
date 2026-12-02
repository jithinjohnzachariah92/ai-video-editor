import { describe, expect, it } from "vitest";

import { biggestDrops, chapterAt, clock, shotAt, shotSpans, stillWatchingAt } from "@/lib/retention";

const spans = shotSpans([
  { index: 0, clip: "a.mov", length: 10, text: ["London lights"] },
  { index: 1, clip: "b.mov", length: 10 }, // manifest lengths are on-screen seconds (speed already applied)
  { index: 2, clip: "c.mov", length: 80 },
]);
const chapters = [{ start: 0, title: "Intro" }, { start: 20, title: "Covent Garden" }];

describe("retention against the edit", () => {
  it("lays shots end to end", () => {
    expect(spans.map((s) => [s.start, s.end])).toEqual([[0, 10], [10, 20], [20, 100]]);
    expect(shotAt(spans, 12)?.index).toBe(1);
    expect(shotAt(spans, 100)?.index).toBe(2); // the very end belongs to the last shot
    expect(chapterAt(chapters, 25)?.title).toBe("Covent Garden");
    expect(clock(434)).toBe("7:14");
  });

  it("finds the biggest falls, skipping rewatch rises, and places them on shots and chapters", () => {
    const points = [
      { position: 0, watchRatio: 1, relativePerformance: null },
      { position: 0.1, watchRatio: 0.6, relativePerformance: null }, // -0.4 during shot 1 (10 s)
      { position: 0.2, watchRatio: 0.65, relativePerformance: null }, // a rewatch rise
      { position: 0.5, watchRatio: 0.5, relativePerformance: null }, // -0.15 at 50 s
      { position: 1, watchRatio: 0.45, relativePerformance: null },
    ];
    const drops = biggestDrops(points, 100, spans, chapters, 2);
    expect(drops.map((d) => [d.seconds, Math.round(d.lost * 100), d.shot?.index, d.chapter?.title])).toEqual([
      [10, 40, 1, "Intro"], [50, 15, 2, "Covent Garden"],
    ]);
    expect(stillWatchingAt(points, 100, 5)).toBeCloseTo(0.8);
    expect(stillWatchingAt([], 100, 5)).toBeNull();
  });
});
