/**
 * The growth brief: what the channel's own breakouts share, which findings point at growth, and what to try
 * next. Pure: built from video records and insights (intelligence.ts) so it can be tested without a database.
 *
 * Growth is judged on outcomes YouTube's own guidance ties to channel growth (docs/agent/youtube_principles.md):
 * a video beating the channel's usual (relViews7), turning viewers into subscribers (subsPer1k), and YouTube
 * choosing to recommend it (discovery). Raw views aren't compared: the audience changed over the years.
 */
import { METRICS, summarise, type Insight, type Metric, type VideoRecord } from "@/lib/insights";

/** A first week at least this many times the channel's usual at the time counts as a breakout. */
export const BREAKOUT = 2;
/** A trait value is "shared by breakouts" when at least MIN_BREAKOUTS and this share of them have it... */
export const SHARED_MIN = 0.3;
/** ...and it is at least this many times as common among them as across the channel. */
export const SHARED_RATIO = 1.5;
export const MIN_BREAKOUTS = 3;

export const GROWTH_METRICS: Metric[] = ["relViews7", "subsPer1k", "discovery", "ctr"];

export interface SharedTrait { trait: string; value: string; breakoutShare: number; channelShare: number }

export interface KindBrief {
  kind: "videos" | "shorts";
  videos: number;
  typical: Partial<Record<Metric, number>>;
  breakouts: { youtubeId: string; title: string; publishedAt: string | null; relViews7: number; traits: Record<string, string> }[];
  shared: SharedTrait[];
  findings: Insight[];
  /** Findings from too few videos to trust yet: worth a deliberate test. */
  toTest: Insight[];
}

export const breakoutsOf = (pool: VideoRecord[]) =>
  pool.filter((r) => (r.metrics.relViews7 ?? 0) >= BREAKOUT).sort((a, b) => b.metrics.relViews7! - a.metrics.relViews7!);

/** Trait values the breakouts have in common, and that the rest of the channel mostly doesn't. */
export const sharedTraits = (breakouts: VideoRecord[], pool: VideoRecord[]): SharedTrait[] => {
  if (breakouts.length < MIN_BREAKOUTS) return [];
  const share = (rs: VideoRecord[], trait: string, value: string) => rs.filter((r) => r.traits[trait] === value).length / rs.length;
  const pairs = new Set(breakouts.flatMap((r) => Object.entries(r.traits).map(([t, v]) => `${t}\u0000${v}`)));
  return [...pairs].map((p) => {
    const [trait, value] = p.split("\u0000");
    return { trait, value, breakoutShare: share(breakouts, trait, value), channelShare: share(pool, trait, value) };
  }).filter((s) => s.breakoutShare * breakouts.length >= MIN_BREAKOUTS && s.breakoutShare >= SHARED_MIN && s.breakoutShare >= s.channelShare * SHARED_RATIO)
    .sort((a, b) => b.breakoutShare / b.channelShare - a.breakoutShare / a.channelShare);
};

export const growthBrief = (records: VideoRecord[], insights: Insight[]): KindBrief[] =>
  (["videos", "shorts"] as const).map((kind) => {
    const pool = records.filter((r) => r.short === (kind === "shorts"));
    const breakouts = breakoutsOf(pool);
    const growth = insights.filter((i) => i.kind === kind && GROWTH_METRICS.includes(i.metric));
    return {
      kind,
      videos: pool.length,
      typical: Object.fromEntries(GROWTH_METRICS.flatMap((m) => {
        const measured = pool.filter((r) => r.metrics[m] !== null);
        return measured.length ? [[m, summarise(measured, m)]] : [];
      })),
      breakouts: breakouts.slice(0, 8).map((r) => ({
        youtubeId: r.youtubeId, title: r.title, publishedAt: r.publishedAt ?? null, relViews7: r.metrics.relViews7!, traits: r.traits,
      })),
      shared: sharedTraits(breakouts, pool),
      findings: growth.filter((i) => i.confidence !== "anecdotal").slice(0, 8),
      toTest: growth.filter((i) => i.confidence === "anecdotal").slice(0, 5),
    };
  });

const pretty = (trait: string, value: string) => `${trait.replace(/_/g, " ")}: ${value}`;

/** The brief as short lines, for agents (and the page's plain-text copy). */
export const briefLines = (brief: KindBrief[]): string[] => brief.flatMap((b) => {
  const label = b.kind === "shorts" ? "Shorts" : "Videos";
  if (!b.videos) return [`${label}: none on the channel yet.`];
  const typical = (Object.entries(b.typical) as [Metric, number][]).map(([m, v]) => `${METRICS[m].label} ${METRICS[m].format(v)}`).join("; ");
  return [
    `${label} (${b.videos}). Typical: ${typical || "not enough data yet"}.`,
    b.breakouts.length
      ? `Breakouts (first week ${BREAKOUT}× the usual or more): ${b.breakouts.map((x) => `"${x.title}" ${x.relViews7.toFixed(1)}×`).join(", ")}.`
      : `No breakouts yet (a first week ${BREAKOUT}× the channel's usual).`,
    ...(b.shared.length
      ? [`What the breakouts share: ${b.shared.slice(0, 6).map((s) => `${pretty(s.trait, s.value)} (${Math.round(s.breakoutShare * 100)}% of breakouts vs ${Math.round(s.channelShare * 100)}% overall)`).join("; ")}.`]
      : []),
    ...b.findings.map((i) => `[${i.confidence}] ${i.statement}`),
    ...(b.toTest.length ? [`Worth a deliberate test (too few videos to trust): ${b.toTest.map((i) => i.statement).join(" ")}`] : []),
  ];
});
