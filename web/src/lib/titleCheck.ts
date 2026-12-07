/**
 * Candidate titles checked in code before one is chosen: YouTube's limits, how each title's shape fares on this
 * channel (the packaging findings, with their confidence), and what the creator's own rewrites in YouTube Studio
 * suggest. It informs the choice; it doesn't make it (an anecdotal finding is a hint, not a rule).
 */
import { titleTraits, type Traits } from "@/lib/traits";
import type { Insight } from "@/lib/insights";

export const MAX_TITLE = 100;          // YouTube refuses longer titles
export const VISIBLE_TITLE = 60;       // about what search results and phones show before cutting the title

export interface TitleRewrite {
  approved: string;
  posted: string;
}

export interface TitleVerdict {
  title: string;
  length: number;
  traits: Traits;
  problems: string[];
  supports: { statement: string; confidence: string }[];
  against: { statement: string; confidence: string }[];
}

const words = (title: string) => new Set(title.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []);

/** What the creator's rewrites have in common: shorter or longer, and the words they added or removed. */
export const rewriteHints = (rewrites: TitleRewrite[]): string[] => {
  if (!rewrites.length) return [];
  const hints: string[] = [];
  const shorter = rewrites.filter((r) => r.posted.length < r.approved.length).length;
  if (shorter * 2 > rewrites.length) hints.push(`you shortened ${shorter} of ${rewrites.length} approved titles`);
  const added = new Map<string, number>();
  const removed = new Map<string, number>();
  for (const r of rewrites) {
    const a = words(r.approved);
    const p = words(r.posted);
    for (const w of p) if (!a.has(w) && w.length > 2) added.set(w, (added.get(w) ?? 0) + 1);
    for (const w of a) if (!p.has(w) && w.length > 2) removed.set(w, (removed.get(w) ?? 0) + 1);
  }
  const top = (m: Map<string, number>) => [...m].sort((x, y) => y[1] - x[1]).slice(0, 5).map(([w, n]) => (n > 1 ? `${w} (${n}x)` : w));
  if (added.size) hints.push(`words you added: ${top(added).join(", ")}`);
  if (removed.size) hints.push(`words you took out: ${top(removed).join(", ")}`);
  return hints;
};

export const checkTitles = (titles: string[], kind: "shorts" | "videos", insights: Insight[]): TitleVerdict[] => {
  const relevant = insights.filter((i) => i.kind === kind && i.trait.startsWith("title_"));
  return titles.map((title) => {
    const clean = title.trim();
    const traits = titleTraits(clean);
    const problems: string[] = [];
    if (!clean) problems.push("empty");
    if (clean.length > MAX_TITLE) problems.push(`${clean.length} characters: YouTube allows ${MAX_TITLE}`);
    else if (clean.length > VISIBLE_TITLE) problems.push(`${clean.length} characters: phones and search show about ${VISIBLE_TITLE}, so the hook must come first`);
    if (/[<>]/.test(clean)) problems.push("YouTube strips < and >");
    const supports = relevant.filter((i) => traits[i.trait] === i.better.value).map((i) => ({ statement: i.statement, confidence: i.confidence }));
    const against = relevant.filter((i) => traits[i.trait] === i.worse.value).map((i) => ({ statement: i.statement, confidence: i.confidence }));
    return { title: clean, length: clean.length, traits, problems, supports, against };
  });
};
