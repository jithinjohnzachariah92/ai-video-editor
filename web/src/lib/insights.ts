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

export type Metric = "ctr" | "viewedPct" | "hookHold" | "views7";

export const METRICS: Record<Metric, { label: string; traits: readonly string[]; format: (v: number) => string }> = {
  ctr: { label: "impressions CTR", traits: TRAIT_GROUPS.packaging, format: (v) => `${(v * 100).toFixed(1)}%` },
  viewedPct: { label: "average % viewed", traits: TRAIT_GROUPS.edit, format: (v) => `${v.toFixed(0)}%` },
  hookHold: { label: "viewers still watching after the hook", traits: TRAIT_GROUPS.edit, format: (v) => `${Math.round(v * 100)}%` },
  views7: { label: "views in the first 7 days", traits: [...TRAIT_GROUPS.packaging, ...TRAIT_GROUPS.edit], format: (v) => `${Math.round(v)}` },
};

export interface VideoRecord {
  youtubeId: string;
  title: string;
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

export const computeInsights = (records: VideoRecord[]): Insight[] => {
  const out: Insight[] = [];
  for (const kind of ["videos", "shorts"] as const) {
    const pool = records.filter((r) => r.short === (kind === "shorts"));
    for (const [metric, spec] of Object.entries(METRICS) as [Metric, (typeof METRICS)[Metric]][]) {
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
          .map(([value, rs]) => ({ value, rs, median: median(rs.map((r) => r.metrics[metric]!)) }))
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
  return out.sort((a, b) => rank[a.confidence] - rank[b.confidence] || b.lift - a.lift);
};

/** The channel's usual value for each metric and kind (the bar a new video is compared with). */
export const baselines = (records: VideoRecord[]) => Object.fromEntries((["videos", "shorts"] as const).map((kind) => {
  const pool = records.filter((r) => r.short === (kind === "shorts"));
  return [kind, Object.fromEntries((Object.keys(METRICS) as Metric[]).map((m) => {
    const values = pool.map((r) => r.metrics[m]).filter((v): v is number => v !== null);
    return [m, values.length ? { median: median(values), n: values.length } : null];
  }))];
})) as Record<"videos" | "shorts", Record<Metric, { median: number; n: number } | null>>;
