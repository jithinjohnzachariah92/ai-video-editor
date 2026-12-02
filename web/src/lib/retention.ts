/**
 * Reading a retention curve against the video's own edit: a point on the curve (0..1 of the video)
 * becomes a moment, a shot of the storyboard and a chapter, and the biggest drops are found. Pure, so
 * the pages and the agent's tools read the curve the same way.
 */
export interface RetentionPoint { position: number; watchRatio: number; relativePerformance: number | null }
export interface ShotSpan { index: number; start: number; end: number; clip: string; text: string[] }
export interface Chapter { start: number; title: string }

/**
 * Shots laid end to end (cuts: their lengths add up to the video's length). A render manifest's shot
 * `length` is already seconds on the output timeline (speed applied), so it's used as it is.
 */
export const shotSpans = (shots: { index: number; length: number; clip: string; text?: string[] }[]): ShotSpan[] => {
  let t = 0;
  return shots.map((s) => {
    const start = t;
    t += s.length;
    return { index: s.index, start, end: t, clip: s.clip, text: s.text ?? [] };
  });
};

export const shotAt = (spans: ShotSpan[], seconds: number): ShotSpan | null =>
  spans.find((s) => seconds >= s.start && seconds < s.end) ?? (spans.length && seconds >= spans[spans.length - 1].end ? spans[spans.length - 1] : null);

export const chapterAt = (chapters: Chapter[], seconds: number): Chapter | null =>
  [...chapters].sort((a, b) => a.start - b.start).filter((c) => c.start <= seconds).at(-1) ?? null;

export interface Drop {
  /** Where the drop ends, 0..1 and seconds. */
  position: number;
  seconds: number;
  /** Share of the audience lost across the step (in watch-ratio points). */
  lost: number;
  shot: ShotSpan | null;
  chapter: Chapter | null;
}

/**
 * The largest falls in the curve, ignoring the opening point (YouTube's first reading is the start of
 * playback) and rises (rewatching). Each drop is placed on the shot and chapter playing at that moment.
 */
export const biggestDrops = (points: RetentionPoint[], durationSeconds: number, spans: ShotSpan[], chapters: Chapter[], n = 3): Drop[] => {
  const sorted = [...points].sort((a, b) => a.position - b.position);
  const steps: Drop[] = [];
  for (let i = 1; i < sorted.length; i += 1) {
    const lost = sorted[i - 1].watchRatio - sorted[i].watchRatio;
    if (lost <= 0) continue;
    const seconds = sorted[i].position * durationSeconds;
    steps.push({ position: sorted[i].position, seconds, lost, shot: shotAt(spans, seconds), chapter: chapterAt(chapters, seconds) });
  }
  return steps.sort((a, b) => b.lost - a.lost).slice(0, n).sort((a, b) => a.position - b.position);
};

/** How many of the viewers who started are still there after `seconds` (the hook's job: the first ~30 s). */
export const stillWatchingAt = (points: RetentionPoint[], durationSeconds: number, seconds: number): number | null => {
  if (!points.length || durationSeconds <= 0) return null;
  const target = Math.min(1, seconds / durationSeconds);
  const sorted = [...points].sort((a, b) => a.position - b.position);
  const after = sorted.find((p) => p.position >= target) ?? sorted[sorted.length - 1];
  const before = [...sorted].reverse().find((p) => p.position <= target) ?? sorted[0];
  if (after.position === before.position) return after.watchRatio;
  const k = (target - before.position) / (after.position - before.position);
  return before.watchRatio + k * (after.watchRatio - before.watchRatio);
};

export const clock = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
