import { describe, expect, it } from "vitest";

import type { Insight } from "@/lib/insights";
import { checkTitles, rewriteHints } from "@/lib/titleCheck";

const insight = (trait: string, better: string, worse: string, statement: string): Insight => ({
  kind: "shorts", metric: "relViews7", trait, better: { value: better, median: 2, n: 6 }, worse: { value: worse, median: 1, n: 6 },
  lift: 1, confidence: "emerging", statement, videos: [],
});

describe("title check", () => {
  it("applies YouTube's limits and the channel's title findings", () => {
    const insights = [
      insight("title_question", "yes", "no", "Shorts with a question in the title got 2x first-week views"),
      insight("title_length", "under 40 chars", "40-60 chars", "Shorter Shorts titles did better"),
      { ...insight("title_caps", "yes", "no", "long videos with caps"), kind: "videos" as const },
    ];
    const [question, long] = checkTitles([
      "Is this London's best street?",
      "London Christmas Lights 2026: The Best Walking Route With Every Stop On A Map And Walk Times",
    ], "shorts", insights);
    expect(question.problems).toEqual([]);
    expect(question.supports.map((s) => s.statement)).toEqual(["Shorts with a question in the title got 2x first-week views", "Shorter Shorts titles did better"]);
    expect(long.problems[0]).toMatch(/phones and search show about 60/);
    expect(long.against.map((s) => s.statement)).toEqual(["Shorts with a question in the title got 2x first-week views"]);
    expect(checkTitles(["x".repeat(101)], "shorts", [])[0].problems[0]).toMatch(/YouTube allows 100/);
  });

  it("summarises the creator's own rewrites, without claiming a pattern from one title", () => {
    const real = [
      { approved: "London Christmas Lights 2026: The Best Walking Route (With Maps)", posted: "London Christmas Lights 2026: The Best ASMR Walk (With Route Map)" },
      { approved: "Borough Market Food Tour with My Parents – Their Honest Verdicts", posted: "What we ate at Borough Market at Christmas" },
      { approved: "Bond Street Christmas Lights | London at Night", posted: "If you love Christmas, you need to see this London street" },
    ];
    expect(rewriteHints(real)).toEqual(["words you added: asmr, walk, map, what, ate", "words you took out: walking, maps, food, tour, with"]);
    expect(rewriteHints([{ approved: "A long approved title here", posted: "Short" }, { approved: "Another long title", posted: "Shorter" }])[0])
      .toBe("you shortened 2 of 2 approved titles");
    expect(rewriteHints([])).toEqual([]);
  });
});
