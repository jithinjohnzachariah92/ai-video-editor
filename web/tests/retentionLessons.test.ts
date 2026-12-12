import { describe, expect, it } from "vitest";

import {
  checkAgainstLessons, factTally, retentionLessons, shotFacts, shotSpans, weakStretches,
  type RetentionPoint, type ShotSpec, type VideoForLessons,
} from "@/lib/retention";

/** A 100-point curve: plain decline, relative performance flat at 0.5 except where `dips` say it falls. */
const curve = (dips: [number, number, number][] = []): RetentionPoint[] =>
  Array.from({ length: 100 }, (_, i) => {
    const position = (i + 1) / 100;
    let rel = 0.5;
    for (const [from, to, depth] of dips) {
      if (position > to) rel -= depth;
      else if (position > from) rel -= depth * (position - from) / (to - from);
    }
    return { position, watchRatio: 1 - position * 0.6, relativePerformance: rel };
  });

const tenSecondShots = (n: number) => shotSpans(Array.from({ length: n }, (_, i) => ({ index: i, length: 10, clip: `c${i}` })));

describe("weakStretches", () => {
  it("finds where the relative curve falls, with every shot in the window", () => {
    const spans = tenSecondShots(40);                           // a 400 s video
    const [w] = weakStretches(curve([[0.5, 0.6, 0.2]]), 400, spans, []);
    expect(w.start).toBeCloseTo(200, 0);
    expect(w.end).toBeCloseTo(240, 0);
    expect(w.fell).toBeCloseTo(0.2, 2);
    expect(w.shots.map((s) => s.index)).toEqual([20, 21, 22, 23]);
  });

  it("ignores gentle drift and the opening", () => {
    const drift = curve([[0.0, 1.0, 0.05]]);                  // 0.0005 a point: background, not a stretch
    expect(weakStretches(drift, 400, tenSecondShots(40), [])).toEqual([]);
    expect(weakStretches(curve([[0.01, 0.06, 0.2]]), 400, tenSecondShots(40), [])).toEqual([]);   // inside the first 30 s
  });

  it("keeps a long fall's steep core, not its gentle tails", () => {
    const pts = curve([[0.3, 0.5, 0.02], [0.5, 0.55, 0.15], [0.55, 0.8, 0.02]]);
    const [w] = weakStretches(pts, 400, tenSecondShots(40), []);
    expect(w.start).toBeGreaterThanOrEqual(195);
    expect(w.end).toBeLessThanOrEqual(225);
  });
});

describe("shotFacts", () => {
  it("states what the storyboard says, not why", () => {
    expect(shotFacts({ music: "pauses" }, 12, 5, null)).toEqual(["long", "long_talking", "no_text"]);
    expect(shotFacts({ music: true, text: [{ text: "x" }], route: {} }, 4, 5, null)).toEqual(["map"]);
    expect(shotFacts({ clip: "a", text: [{}] }, 4, 5, { clip: "a" })).toEqual(["same_clip_as_before"]);
  });
});

const video = (id: string, specs: ShotSpec[], dips: [number, number, number][]): VideoForLessons => ({
  youtubeId: id, title: id, short: false, duration: 400, retention: curve(dips), spans: tenSecondShots(40), specs,
});

describe("retentionLessons", () => {
  const talkingAt = (indices: number[]) => Array.from({ length: 40 }, (_, i) => (indices.includes(i) ? { music: false, text: [{}] } : { text: [{}] }));

  it("a fact in weak stretches of two videos, much more than elsewhere, is a lesson (anecdotal)", () => {
    const a = video("a", talkingAt([21, 22]), [[0.5, 0.6, 0.2]]);
    const b = video("b", talkingAt([31, 32]), [[0.75, 0.85, 0.2]]);
    const lessons = retentionLessons([a, b]);
    expect(lessons.map((l) => l.fact)).toContain("talking");
    expect(lessons.find((l) => l.fact === "talking")!.confidence).toBe("anecdotal");
  });

  it("one video is never enough", () => {
    expect(retentionLessons([video("a", talkingAt([21, 22]), [[0.5, 0.6, 0.2]])])).toEqual([]);
  });

  it("a fact as common everywhere as in weak stretches is not a lesson", () => {
    const everywhere = Array.from({ length: 40 }, (_, i) => (i % 2 ? { music: false, text: [{}] } : { text: [{}] }));
    expect(retentionLessons([video("a", everywhere, [[0.5, 0.6, 0.2]]), video("b", everywhere, [[0.75, 0.85, 0.2]])])).toEqual([]);
    expect(factTally([video("a", everywhere, [[0.5, 0.6, 0.2]])]).videosRead).toBe(1);
  });
});

describe("checkAgainstLessons", () => {
  it("flags the storyboard's matching shots with the toolkit's fix", () => {
    const lessons = [{ fact: "long_talking" as const, inWeak: 0.3, elsewhere: 0.05, weakShots: 6, videos: 2, confidence: "anecdotal" as const }];
    const flags = checkAgainstLessons([{ length: 4 }, { length: 4, music: "pauses" }, { length: 14, music: "pauses" }, { length: 5 }], lessons);
    expect(flags).toEqual([{ shot: 3, facts: ["long_talking"], fix: expect.stringContaining("bin/ave tighten") }]);
  });
});
