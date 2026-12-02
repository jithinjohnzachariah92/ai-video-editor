/**
 * The channel's intelligence: every synced video as a record of its choices (traits) and comparable
 * results (metrics), and what the comparisons say (lib/insights.ts). Metrics only count once there is
 * enough data to mean something:
 *   ctr        lifetime impressions CTR, from MIN_IMPRESSIONS impressions
 *   viewedPct  average % viewed, from MIN_VIEWS views
 *   hookHold   share still watching after 30 s (a third of a Short, up to 15 s), when YouTube has a curve
 *   views7     views in the first 7 days, for videos at least 7 days old (a baseline; never compared)
 *   relViews7  views7 against the median views7 of the channel's previous RECENT_PEERS videos of the same
 *              kind (from MIN_PEERS of them): "did it beat the channel's usual at the time?"
 *   subsPer1k  subscribers gained per 1,000 views over the first 28 days (videos 28+ days old, MIN_VIEWS_28 views)
 *   discovery  share of lifetime views from YouTube recommending it (Home, suggested videos, the Shorts feed),
 *              from MIN_TRAFFIC_VIEWS views. Subscription feeds aren't counted: that's the existing audience.
 */
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { and, eq, gte, lte, sql } from "drizzle-orm";

import { briefLines, growthBrief } from "@/lib/growth";
import { baselines, computeInsights, median, type Metric, type VideoRecord } from "@/lib/insights";
import { stillWatchingAt } from "@/lib/retention";
import { validDeclared, videoTraits, type Traits } from "@/lib/traits";
import { experimentLine } from "@/lib/experiments";
import { refreshExperiments } from "@/server/analytics/experiments";
import { recentNiche } from "@/server/analytics/niche";
import { channelVideoRows, retentionOf, trafficOf, videoTotals } from "@/server/analytics/store";
import { isShort, uploadedManifest } from "@/server/analytics/views";
import type { StudioDb } from "@/server/db/client";
import { ytDailyMetrics, ytVideoTraits } from "@/server/db/schema";
import { paths } from "@/server/workspace/paths";

export const MIN_IMPRESSIONS = 100;
export const MIN_VIEWS = 20;
export const RECENT_PEERS = 10;
export const MIN_PEERS = 3;
export const MIN_VIEWS_28 = 100;
export const MIN_TRAFFIC_VIEWS = 50;
/** Traffic sources where YouTube chose to recommend the video (not search, not subscriptions, not links). */
export const RECOMMENDED_SOURCES = new Set(["BROWSE", "RELATED_VIDEO", "SHORTS"]);

const traitsFile = (project: string) => join(paths().projects, project, "youtube_traits.json");

/** Declared traits of a studio project (beside its package), or {}. */
export const readProjectTraits = (project: string): Traits => {
  try {
    const data = JSON.parse(readFileSync(traitsFile(project), "utf8")) as unknown;
    return data && typeof data === "object" && !Array.isArray(data)
      ? Object.fromEntries(Object.entries(data as Record<string, unknown>).filter(([, v]) => typeof v === "string")) as Traits
      : {};
  } catch {
    return {};
  }
};

/** Merge declared traits into a project's file (validated; written atomically). Returns problems, or []. */
export const saveProjectTraits = (project: string, traits: Traits): string[] => {
  const problems = validDeclared(traits);
  if (problems.length) return problems;
  const merged = { ...readProjectTraits(project), ...traits };
  const tmp = `${traitsFile(project)}.part`;
  writeFileSync(tmp, `${JSON.stringify(merged, null, 1)}\n`);
  renameSync(tmp, traitsFile(project));
  return [];
};

export const videoDeclaredTraits = (db: StudioDb, youtubeId: string): Traits => Object.fromEntries(
  db.select({ key: ytVideoTraits.key, value: ytVideoTraits.value }).from(ytVideoTraits).where(eq(ytVideoTraits.youtubeId, youtubeId)).all()
    .map((r) => [r.key, r.value]));

/** Declare traits on any channel video (for videos the studio didn't make). Returns problems, or []. */
export const saveVideoTraits = (db: StudioDb, youtubeId: string, traits: Traits, at = new Date().toISOString()): string[] => {
  const problems = validDeclared(traits);
  if (problems.length) return problems;
  for (const [key, value] of Object.entries(traits)) {
    db.insert(ytVideoTraits).values({ youtubeId, key, value, updatedAt: at })
      .onConflictDoUpdate({ target: [ytVideoTraits.youtubeId, ytVideoTraits.key], set: { value, updatedAt: at } }).run();
  }
  return [];
};

const windowTotals = (db: StudioDb, youtubeId: string, publishedAt: string | null, days: number, today: string) => {
  if (!publishedAt) return null;
  const start = publishedAt.slice(0, 10);
  const end = new Date(Date.parse(`${start}T00:00:00Z`) + (days - 1) * 86_400_000).toISOString().slice(0, 10);
  if (end >= today) return null; // not old enough yet
  const row = db.select({
    views: sql<number | null>`sum(${ytDailyMetrics.views})`,
    subscribers: sql<number | null>`sum(${ytDailyMetrics.subscribersGained})`,
    days: sql<number>`count(*)`,
  }).from(ytDailyMetrics).where(and(eq(ytDailyMetrics.youtubeId, youtubeId), gte(ytDailyMetrics.day, start), lte(ytDailyMetrics.day, end))).get();
  return row && row.days > 0 ? { views: row.views ?? 0, subscribers: row.subscribers ?? 0 } : null;
};

const discoveryShare = (db: StudioDb, youtubeId: string): number | null => {
  const traffic = trafficOf(db, youtubeId);
  const total = traffic.reduce((s, t) => s + t.views, 0);
  if (total < MIN_TRAFFIC_VIEWS) return null;
  return traffic.filter((t) => RECOMMENDED_SOURCES.has(t.source)).reduce((s, t) => s + t.views, 0) / total;
};

/** Each video's first week against the median of the channel's previous videos of the same kind. */
export const relativeToPeers = (rows: { id: string; short: boolean; publishedAt: string | null; views7: number | null }[]): Map<string, number> => {
  const out = new Map<string, number>();
  for (const short of [true, false]) {
    const seen: number[] = [];
    for (const r of rows.filter((x) => x.short === short && x.publishedAt).sort((a, b) => a.publishedAt!.localeCompare(b.publishedAt!))) {
      if (r.views7 === null) continue;
      const peers = seen.slice(-RECENT_PEERS);
      const usual = peers.length >= MIN_PEERS ? median(peers) : null;
      if (usual !== null && usual > 0) out.set(r.id, r.views7 / usual);
      seen.push(r.views7);
    }
  }
  return out;
};

export const videoRecords = (db: StudioDb, today = new Date().toISOString().slice(0, 10)): VideoRecord[] => {
  const totals = videoTotals(db);
  const base = channelVideoRows(db).filter((v) => v.privacy !== "private").map((v) => {
    const short = isShort(v);
    const manifest = uploadedManifest(db, v.youtubeId, v.project);
    const declared = { ...videoDeclaredTraits(db, v.youtubeId), ...(v.project ? readProjectTraits(v.project) : {}) };
    const t = totals.get(v.youtubeId);
    const duration = manifest?.output?.duration ?? v.durationSeconds ?? 0;
    const retention = retentionOf(db, v.youtubeId);
    const week = windowTotals(db, v.youtubeId, v.publishedAt, 7, today);
    const month = windowTotals(db, v.youtubeId, v.publishedAt, 28, today);
    return {
      v, short,
      record: {
        youtubeId: v.youtubeId, title: v.title, short, project: v.project,
        traits: videoTraits({ title: v.title, durationSeconds: v.durationSeconds, short, description: v.description }, manifest?.techniques, declared),
        metrics: {
          relViews7: null,
          subsPer1k: month && month.views >= MIN_VIEWS_28 ? (month.subscribers / month.views) * 1000 : null,
          discovery: discoveryShare(db, v.youtubeId),
          ctr: t?.ctr != null && (t.impressions ?? 0) >= MIN_IMPRESSIONS ? t.ctr : null,
          hookHold: retention.length ? stillWatchingAt(retention, duration, short ? Math.min(duration / 3, 15) : 30) : null,
          viewedPct: t?.viewedPct != null && t.views >= MIN_VIEWS ? t.viewedPct : null,
          views7: week ? week.views : null,
        } as Record<Metric, number | null>,
        weights: { subsPer1k: month?.views ?? 0, discovery: trafficOf(db, v.youtubeId).reduce((s, t) => s + t.views, 0) },
      } satisfies VideoRecord,
    };
  });
  const rel = relativeToPeers(base.map((b) => ({ id: b.v.youtubeId, short: b.short, publishedAt: b.v.publishedAt, views7: b.record.metrics.views7 })));
  return base.map((b) => ({ ...b.record, publishedAt: b.v.publishedAt, metrics: { ...b.record.metrics, relViews7: rel.get(b.v.youtubeId) ?? null } }));
};

export const channelIntelligence = (db: StudioDb) => {
  const records = videoRecords(db);
  return { records, insights: computeInsights(records), baselines: baselines(records) };
};

/** The growth brief every chat reads before proposing anything: own breakouts, growth findings, niche outliers. */
export const channelGrowthBrief = (db: StudioDb) => {
  const { records, insights } = channelIntelligence(db);
  const brief = growthBrief(records, insights);
  const experiments = refreshExperiments(db, records);
  return {
    records: records.length, brief, niche: recentNiche(db), experiments,
    lines: [...briefLines(brief), ...experiments.filter((e) => e.status !== "stopped").slice(0, 6).map(experimentLine)],
  };
};
