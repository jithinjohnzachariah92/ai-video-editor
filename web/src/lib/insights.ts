/**
 * What the channel's own numbers say, computed (never generated): for each metric, videos of the same
 * kind (Shorts with Shorts, videos with videos) are split by a trait, and the groups' medians compared.
 * Every finding carries its evidence (the videos, the medians, the group sizes) and an honest
 * confidence from the smaller group's size:
 *   anecdotal   fewer than 5 videos on a side: a hint to try again, not a rule
 *   emerging    5 to 14
 *   consistent  15 or more on both sides
 * Differences under MIN_LIFT are not reported. Correlation, not proof: statements say "did better",
 * never "causes".
 */
import { TRAIT_GROUPS, type Traits } from "@/lib/traits";

export type Metric = "relViews7" | "subsPer1k" | "discovery" | "ctr" | "hookHold" | "viewedPct" | "views7";

/**
 * The metrics, growth first. Raw first-week views (views7) are kept as a baseline but never compared
 * across videos: a channel's audience changes over the years, so a choice would be confused with when the
 * video came out. relViews7 compares each video with the channel's usual at the time instead.
 */
export const METRICS: Record<Metric, { label: string; traits: readonly string[]; format: (v: number) => string; compare: boolean; pooled?: boolean }> = {
  relViews7: { label: "first-week views relative to the channel's usual then", traits: [...TRAIT_GROUPS.packaging, ...TRAIT_GROUPS.edit, ...TRAIT_GROUPS.content],
    format: (v) => `${v.toFixed(1)}×`, compare: true },
  subsPer1k: { label: "subscriber gain per 1,000 views", traits: [...TRAIT_GROUPS.packaging, ...TRAIT_GROUPS.edit, ...TRAIT_GROUPS.content],
    format: (v) => v.toFixed(1), compare: true, pooled: true },
  discovery: { label: "share of views from YouTube recommending it", traits: [...TRAIT_GROUPS.packaging, ...TRAIT_GROUPS.edit, ...TRAIT_GROUPS.content],
    format: (v) => `${Math.round(v * 100)}%`, compare: true, pooled: true },
  ctr: { label: "impressions CTR", traits: TRAIT_GROUPS.packaging, format: (v) => `${(v * 100).toFixed(1)}%`, compare: true },
  hookHold: { label: "viewers still watching after the hook", traits: TRAIT_GROUPS.edit, format: (v) => `${Math.round(v * 100)}%`, compare: true },
  viewedPct: { label: "average % viewed", traits: TRAIT_GROUPS.edit, format: (v) => `${v.toFixed(0)}%`, compare: true },
  views7: { label: "views in the first 7 days", traits: [], format: (v) => `${Math.round(v)}`, compare: false },
};

/** Growth outcomes come first when findings are ranked. */
export const METRIC_ORDER: Metric[] = ["relViews7", "subsPer1k", "discovery", "ctr", "hookHold", "viewedPct", "views7"];

export interface VideoRecord {
  youtubeId: string;
  title: string;
  publishedAt?: string | null;
  /**
   * What a pooled metric is a share of (views for subsPer1k and discovery). Pooled metrics are summarised as
   * a weighted mean (= total subscribers / total views), not a median: most single Shorts gain 0 subscribers,
   * so a median would read 0 for every group and hide real differences.
   */
  weights?: Partial<Record<Metric, number>>;
  short: boolean;
  project: string | null;
  traits: Traits;
  /** null when there isn't enough data yet (too few impressions or views, or too young). */
  metrics: Record<Metric, number | null>;
}

export type Confidence = "anecdotal" | "emerging" | "consistent";

export interface Insight {
  kind: "shorts" | "videos";
  metric: Metric;
  trait: string;
  better: { value: string; median: number; n: number };
  worse: { value: string; median: number; n: number };
  /** Relative difference of the better median over the worse. */
  lift: number;
  confidence: Confidence;
  statement: string;
  videos: string[];
}

export const MIN_LIFT = 0.1;

export const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export const confidenceFor = (smallerGroup: number): Confidence =>
  smallerGroup >= 15 ? "consistent" : smallerGroup >= 5 ? "emerging" : "anecdotal";

const pretty = (trait: string, value: string) => `${trait.replace(/_/g, " ")}: ${value}`;

/** A group's typical value: the weighted mean for pooled metrics, the median otherwise. */
export const summarise = (rs: VideoRecord[], metric: Metric): number => {
  if (!METRICS[metric].pooled) return median(rs.map((r) => r.metrics[metric]!));
  const w = rs.map((r) => r.weights?.[metric] ?? 1);
  const total = w.reduce((s, x) => s + x, 0);
  return total > 0 ? rs.reduce((s, r, i) => s + r.metrics[metric]! * w[i], 0) / total : 0;
};

export const computeInsights = (records: VideoRecord[]): Insight[] => {
  const out: Insight[] = [];
  for (const kind of ["videos", "shorts"] as const) {
    const pool = records.filter((r) => r.short === (kind === "shorts"));
    for (const [metric, spec] of Object.entries(METRICS) as [Metric, (typeof METRICS)[Metric]][]) {
      if (!spec.compare) continue;
      const measured = pool.filter((r) => r.metrics[metric] !== null);
      if (measured.length < 2) continue;
      for (const trait of spec.traits) {
        const groups = new Map<string, VideoRecord[]>();
        for (const r of measured) {
          const value = r.traits[trait];
          if (value !== undefined) groups.set(value, [...(groups.get(value) ?? []), r]);
        }
        if (groups.size < 2) continue;
        const ranked = [...groups.entries()]
          .map(([value, rs]) => ({ value, rs, median: summarise(rs, metric) }))
          .sort((a, b) => b.median - a.median);
        const [best, worst] = [ranked[0], ranked[ranked.length - 1]];
        if (worst.median <= 0 && best.median <= 0) continue;
        const lift = worst.median > 0 ? best.median / worst.median - 1 : Infinity;
        if (lift < MIN_LIFT) continue;
        const confidence = confidenceFor(Math.min(best.rs.length, worst.rs.length));
        out.push({
          kind, metric, trait, lift, confidence,
          better: { value: best.value, median: best.median, n: best.rs.length },
          worse: { value: worst.value, median: worst.median, n: worst.rs.length },
          statement: `${kind === "shorts" ? "Shorts" : "Videos"} with ${pretty(trait, best.value)} had a higher ${spec.label} ` +
            `(${spec.format(best.median)} vs ${spec.format(worst.median)} for ${pretty(trait, worst.value)}; ` +
            `${best.rs.length} vs ${worst.rs.length} video${worst.rs.length === 1 ? "" : "s"}).`,
          videos: [...best.rs, ...worst.rs].map((r) => r.youtubeId),
        });
      }
    }
  }
  const rank: Record<Confidence, number> = { consistent: 0, emerging: 1, anecdotal: 2 };
  return out.sort((a, b) => rank[a.confidence] - rank[b.confidence] || METRIC_ORDER.indexOf(a.metric) - METRIC_ORDER.indexOf(b.metric) || b.lift - a.lift);
};

/** The channel's usual value for each metric and kind (the bar a new video is compared with). */
export const baselines = (records: VideoRecord[]) => Object.fromEntries((["videos", "shorts"] as const).map((kind) => {
  const pool = records.filter((r) => r.short === (kind === "shorts"));
  return [kind, Object.fromEntries(METRIC_ORDER.map((m) => {
    const measured = pool.filter((r) => r.metrics[m] !== null);
    return [m, measured.length ? { typical: summarise(measured, m), n: measured.length } : null];
  }))];
})) as Record<"videos" | "shorts", Record<Metric, { typical: number; n: number } | null>>;
