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

/**
 * Stretches where the video lost viewers faster than similar videos do: runs of consecutive falls in YouTube's
 * relative retention (0..1 against videos of similar length at that moment). Raw drops are mostly every
 * video's natural opening decline; the relative curve takes that out. The curve has 100 points, so a point
 * can span several shots: every shot in the window is listed, none is singled out. The opening (the hook's
 * window) is left to stillWatchingAt.
 */
export interface WeakStretch { start: number; end: number; fell: number; shots: ShotSpan[]; chapter: Chapter | null }

export const WEAK_STRETCH_MIN_FALL = 0.05;
/** Relative retention per curve point that counts as gentle drift rather than a stretch losing people. */
export const BACKGROUND_FALL = 0.01;

export const weakStretches = (points: RetentionPoint[], durationSeconds: number, spans: ShotSpan[], chapters: Chapter[],
  { n = 3, openingSeconds = 30, minFall = WEAK_STRETCH_MIN_FALL } = {}): WeakStretch[] => {
  const sorted = [...points].filter((p) => p.relativePerformance !== null).sort((a, b) => a.position - b.position);
  const runs: WeakStretch[] = [];
  let i = 1;
  while (i < sorted.length) {
    if (sorted[i].relativePerformance! >= sorted[i - 1].relativePerformance!) { i += 1; continue; }
    const runFrom = i - 1;
    while (i < sorted.length && sorted[i].relativePerformance! < sorted[i - 1].relativePerformance!) i += 1;
    // the run's steep core: the consecutive steps whose fall beyond a gentle background rate adds up most
    // (a run of falls keeps growing through mild declines, to 50-60 s and a dozen shots - too broad to act on)
    let best = 0, bestFrom = runFrom, bestTo = runFrom, sum = 0, from0 = runFrom;
    for (let k = runFrom + 1; k < i; k += 1) {
      const gain = sorted[k - 1].relativePerformance! - sorted[k].relativePerformance! - BACKGROUND_FALL;
      if (sum <= 0) { sum = 0; from0 = k - 1; }
      sum += gain;
      if (sum > best) { best = sum; bestFrom = from0; bestTo = k; }
    }
    if (bestTo === bestFrom) continue;
    const from = bestFrom, to = bestTo;
    const start = sorted[from].position * durationSeconds;
    const end = sorted[to].position * durationSeconds;
    const fell = sorted[from].relativePerformance! - sorted[to].relativePerformance!;
    if (fell >= minFall && start >= openingSeconds) {
      runs.push({ start, end, fell, shots: spans.filter((s) => s.end > start && s.start < end), chapter: chapterAt(chapters, start) });
    }
  }
  return runs.sort((a, b) => b.fell - a.fell).slice(0, n).sort((a, b) => a.start - b.start);
};

/** What the storyboard says about a shot - facts, not causes. */
export type ShotFact = "long" | "long_talking" | "talking" | "no_text" | "map" | "same_clip_as_before";

export interface ShotSpec { clip?: string; route?: unknown; music?: boolean | string; text?: unknown[] }

export const LONG_FACTOR = 2;

const isTalking = (spec: ShotSpec): boolean => spec.music === false || spec.music === "pauses" || spec.music === "duck";

export const shotFacts = (spec: ShotSpec, length: number, typicalLength: number, previous: ShotSpec | null): ShotFact[] => {
  const facts: ShotFact[] = [];
  const long = typicalLength > 0 && length >= LONG_FACTOR * typicalLength;
  if (long) facts.push("long");
  if (isTalking(spec)) facts.push(long ? "long_talking" : "talking");
  if (!spec.text?.length) facts.push("no_text");
  if (spec.route) facts.push("map");
  if (previous?.clip && spec.clip && previous.clip === spec.clip) facts.push("same_clip_as_before");
  return facts;
};

export const median = (values: number[]): number => {
  const v = [...values].sort((a, b) => a - b);
  if (!v.length) return 0;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

/** One studio-made video, read for lessons: its curve, shots on the timeline and the storyboard's shot specs. */
export interface VideoForLessons {
  youtubeId: string; title: string; short: boolean; duration: number;
  retention: RetentionPoint[]; spans: ShotSpan[]; specs: ShotSpec[];
}

export interface Lesson {
  fact: ShotFact;
  /** Share of shots with this fact inside weak stretches, and elsewhere (after the opening). */
  inWeak: number; elsewhere: number;
  weakShots: number; videos: number;
  /** "anecdotal" below 5 videos with it in a weak stretch: a hint to watch, not a rule. */
  confidence: "anecdotal" | "emerging";
}

export const LESSON_MIN_RATIO = 1.5;

/**
 * Which shot facts turn up in weak stretches more often than elsewhere, across the creator's own videos.
 * A fact counts as a lesson when it's at least LESSON_MIN_RATIO times as common in weak stretches and seen in
 * them in two or more videos. Correlation from a few videos: the confidence label says how few.
 */
export interface FactTally { fact: ShotFact; inWeak: number; elsewhere: number; weakShots: number; videos: number }

/** For every shot fact: how common it is inside weak stretches and elsewhere (after the opening), across videos. */
export const factTally = (videos: VideoForLessons[]): { tally: FactTally[]; videosRead: number } => {
  const tally = new Map<ShotFact, { weak: number; other: number; videos: Set<string> }>();
  let weakTotal = 0;
  let otherTotal = 0;
  let videosRead = 0;
  for (const v of videos) {
    if (!v.retention.length || !v.spans.length) continue;
    videosRead += 1;
    const opening = v.short ? Math.min(v.duration / 3, 15) : 30;
    const weak = new Set(weakStretches(v.retention, v.duration, v.spans, [], { openingSeconds: opening }).flatMap((w) => w.shots.map((s) => s.index)));
    const typical = median(v.spans.map((s) => s.end - s.start));
    v.spans.forEach((s, k) => {
      if (s.end <= opening) return;
      const inWeak = weak.has(s.index);
      if (inWeak) weakTotal += 1; else otherTotal += 1;
      for (const fact of shotFacts(v.specs[s.index] ?? {}, s.end - s.start, typical, k ? v.specs[v.spans[k - 1].index] ?? null : null)) {
        const t = tally.get(fact) ?? { weak: 0, other: 0, videos: new Set<string>() };
        if (inWeak) { t.weak += 1; t.videos.add(v.youtubeId); } else t.other += 1;
        tally.set(fact, t);
      }
    });
  }
  return {
    videosRead,
    tally: [...tally].map(([fact, t]) => ({ fact, inWeak: weakTotal ? t.weak / weakTotal : 0, elsewhere: otherTotal ? t.other / otherTotal : 0,
      weakShots: t.weak, videos: t.videos.size })),
  };
};

export const retentionLessons = (videos: VideoForLessons[]): Lesson[] =>
  factTally(videos).tally
    .filter((t) => t.videos >= 2 && t.inWeak >= LESSON_MIN_RATIO * Math.max(t.elsewhere, 0.01))
    .map((t) => ({ ...t, confidence: t.videos >= 5 ? "emerging" as const : "anecdotal" as const }))
    .sort((a, b) => b.inWeak / Math.max(b.elsewhere, 0.01) - a.inWeak / Math.max(a.elsewhere, 0.01));

/** What to do about a shot that matches a lesson, in the toolkit's own terms. */
export const FIXES: Record<ShotFact, string> = {
  long_talking: "tighten its pauses (bin/ave tighten <name> --shots N), or cut away to what's being talked about every few seconds (J/L cuts keep the voice running)",
  long: "shorten it towards the video's typical shot, or split it with a cutaway",
  talking: "keep it tight and give it a caption or a line of on-screen text",
  no_text: "add a short on-screen line saying where we are or what's coming",
  map: "keep the map leg short, or run it under the walk instead of on its own",
  same_clip_as_before: "cut to another angle or a cutaway between the two pieces",
};

export interface StoryboardFlag { shot: number; facts: ShotFact[]; fix: string }

/** Shots in a storyboard that match a lesson, each with the fix for its strongest fact. */
export const checkAgainstLessons = (specs: (ShotSpec & { length: number | null })[], lessons: Lesson[]): StoryboardFlag[] => {
  const known = specs.map((s) => s.length).filter((l): l is number => l !== null);
  const typical = median(known);
  const order = lessons.map((l) => l.fact);
  const flags: StoryboardFlag[] = [];
  specs.forEach((spec, i) => {
    const facts = shotFacts(spec, spec.length ?? 0, typical, i ? specs[i - 1] : null).filter((f) => order.includes(f));
    if (facts.length) {
      const strongest = facts.sort((a, b) => order.indexOf(a) - order.indexOf(b))[0];
      flags.push({ shot: i + 1, facts, fix: FIXES[strongest] });
    }
  });
  return flags;
};
