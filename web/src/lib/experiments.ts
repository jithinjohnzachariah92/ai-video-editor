/**
 * Experiments: a finding worth testing, applied on purpose to the next few videos of one kind, then measured
 * against the channel's usual before the test. Pure: evaluated from video records (intelligence.ts) so the
 * same code serves the Analytics page, the growth brief and tests.
 *
 * Which videos are in the test is read from their traits, not from a list someone keeps: a video of the
 * experiment's kind, published after it started, that has the trait value being tested. Videos of that kind
 * published during the test without it are reported alongside, as a check on what else changed.
 */
import { confidenceFor, METRICS, MIN_LIFT, summarise, type Confidence, type Metric, type VideoRecord } from "@/lib/insights";

export type ExperimentKind = "videos" | "shorts";
export type ExperimentStatus = "running" | "concluded" | "stopped";
export type Verdict = "helped" | "hurt" | "no clear difference";

/** The growth measures an experiment can be judged on. */
export const EXPERIMENT_METRICS = ["relViews7", "subsPer1k", "discovery", "ctr"] as const satisfies readonly Metric[];
export type ExperimentMetric = (typeof EXPERIMENT_METRICS)[number];

export const MIN_TARGET = 3;
export const MAX_TARGET = 10;
export const DEFAULT_TARGET = 5;
/** The baseline: this many videos of the kind published just before the test. */
export const BASELINE_VIDEOS = 10;

export interface Experiment {
  id: number;
  kind: ExperimentKind;
  trait: string;
  value: string;
  metric: ExperimentMetric;
  target: number;
  hypothesis: string;
  basis: string;
  status: ExperimentStatus;
  startedAt: string;
  endedAt: string | null;
  stopReason: string | null;
  result: ExperimentResult | null;
}

export interface Group { n: number; typical: number | null; videos: { youtubeId: string; title: string; value: number | null }[] }

export interface ExperimentResult {
  /** Videos with the treatment (up to target), and how many of them have the metric yet. */
  treated: Group & { measured: number };
  before: Group;
  alongside: Group;
  /** Set once `target` treated videos are measured. */
  verdict: Verdict | null;
  lift: number | null;
  confidence: Confidence | null;
  evaluatedAt: string;
}

const isKind = (r: VideoRecord, kind: ExperimentKind) => r.short === (kind === "shorts");
const published = (r: VideoRecord) => r.publishedAt ?? "";

const group = (rs: VideoRecord[], metric: Metric): Group => {
  const measured = rs.filter((r) => r.metrics[metric] !== null);
  return {
    n: measured.length,
    typical: measured.length ? summarise(measured, metric) : null,
    videos: rs.map((r) => ({ youtubeId: r.youtubeId, title: r.title, value: r.metrics[metric] })),
  };
};

export const verdictFor = (lift: number): Verdict => lift >= MIN_LIFT ? "helped" : lift <= -MIN_LIFT ? "hurt" : "no clear difference";

export const evaluateExperiment = (e: Pick<Experiment, "kind" | "trait" | "value" | "metric" | "target" | "startedAt">,
  records: VideoRecord[], now = new Date()): ExperimentResult => {
  const pool = records.filter((r) => isKind(r, e.kind) && r.publishedAt).sort((a, b) => published(a).localeCompare(published(b)));
  const during = pool.filter((r) => published(r) >= e.startedAt);
  const treatedAll = during.filter((r) => r.traits[e.trait] === e.value).slice(0, e.target);
  const treated = group(treatedAll, e.metric);
  const before = group(pool.filter((r) => published(r) < e.startedAt && r.metrics[e.metric] !== null).slice(-BASELINE_VIDEOS), e.metric);
  const alongside = group(during.filter((r) => r.traits[e.trait] !== e.value), e.metric);
  const done = treated.n >= e.target && treated.typical !== null && before.typical !== null;
  const lift = done && before.typical !== 0 ? (treated.typical! - before.typical!) / Math.abs(before.typical!) : null;
  return {
    treated: { ...treated, measured: treated.n },
    before, alongside,
    verdict: done ? (lift === null ? "no clear difference" : verdictFor(lift)) : null,
    lift,
    confidence: done ? confidenceFor(Math.min(treated.n, before.n)) : null,
    evaluatedAt: now.toISOString(),
  };
};

const pretty = (trait: string, value: string) => `${trait.replace(/_/g, " ")}: ${value}`;
const kindLabel = (k: ExperimentKind, n = 2) => k === "shorts" ? (n === 1 ? "Short" : "Shorts") : (n === 1 ? "video" : "videos");

/** One line an agent or the page can show. */
export const experimentLine = (e: Experiment): string => {
  const m = METRICS[e.metric];
  const r = e.result;
  const what = `${pretty(e.trait, e.value)} on ${kindLabel(e.kind)}`;
  if (e.status === "stopped") return `Stopped: ${what} (${e.stopReason ?? "no reason given"}).`;
  if (!r || r.verdict === null) {
    const published = r?.treated.videos.length ?? 0;
    return `Running since ${e.startedAt.slice(0, 10)}: ${what}. Apply it to the next ${kindLabel(e.kind)} unless the creator says otherwise. ` +
      `${published} of ${e.target} published with it, ${r?.treated.measured ?? 0} measured (${m.label}).`;
  }
  const fmt = (v: number | null) => v === null ? "n/a" : m.format(v);
  return `Tested ${what}: ${r.verdict} (${m.label} ${fmt(r.treated.typical)} vs ${fmt(r.before.typical)} before; ` +
    `${r.treated.n} vs ${r.before.n} videos; ${r.confidence}).`;
};
