/**
 * The channel's intelligence: every synced video as a record of its choices (traits) and comparable
 * results (metrics), and what the comparisons say (lib/insights.ts). Metrics only count once there is
 * enough data to mean something:
 *   ctr        lifetime impressions CTR, from MIN_IMPRESSIONS impressions
 *   viewedPct  average % viewed, from MIN_VIEWS views
 *   hookHold   share still watching after 30 s (a third of a Short, up to 15 s), when YouTube has a curve
 *   views7     views in the first 7 days, for videos at least 7 days old (so age doesn't skew it)
 */
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { and, eq, gte, lte, sql } from "drizzle-orm";

import { baselines, computeInsights, type Metric, type VideoRecord } from "@/lib/insights";
import { stillWatchingAt } from "@/lib/retention";
import { validDeclared, videoTraits, type Traits } from "@/lib/traits";
import { channelVideoRows, retentionOf, videoTotals } from "@/server/analytics/store";
import { isShort, uploadedManifest } from "@/server/analytics/views";
import type { StudioDb } from "@/server/db/client";
import { ytDailyMetrics, ytVideoTraits } from "@/server/db/schema";
import { paths } from "@/server/workspace/paths";

export const MIN_IMPRESSIONS = 100;
export const MIN_VIEWS = 20;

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

const firstWeekViews = (db: StudioDb, youtubeId: string, publishedAt: string | null, today: string): number | null => {
  if (!publishedAt) return null;
  const start = publishedAt.slice(0, 10);
  const end = new Date(Date.parse(`${start}T00:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10);
  if (end >= today) return null; // not a full week old yet
  const row = db.select({ views: sql<number | null>`sum(${ytDailyMetrics.views})`, days: sql<number>`count(*)` }).from(ytDailyMetrics)
    .where(and(eq(ytDailyMetrics.youtubeId, youtubeId), gte(ytDailyMetrics.day, start), lte(ytDailyMetrics.day, end))).get();
  return row && row.days > 0 ? row.views ?? 0 : null;
};

export const videoRecords = (db: StudioDb, today = new Date().toISOString().slice(0, 10)): VideoRecord[] => {
  const totals = videoTotals(db);
  return channelVideoRows(db).filter((v) => v.privacy !== "private").map((v) => {
    const short = isShort(v);
    const manifest = uploadedManifest(db, v.youtubeId, v.project);
    const declared = { ...videoDeclaredTraits(db, v.youtubeId), ...(v.project ? readProjectTraits(v.project) : {}) };
    const t = totals.get(v.youtubeId);
    const duration = manifest?.output?.duration ?? v.durationSeconds ?? 0;
    const retention = retentionOf(db, v.youtubeId);
    const metrics: Record<Metric, number | null> = {
      ctr: t?.ctr != null && (t.impressions ?? 0) >= MIN_IMPRESSIONS ? t.ctr : null,
      viewedPct: t?.viewedPct != null && t.views >= MIN_VIEWS ? t.viewedPct : null,
      hookHold: retention.length ? stillWatchingAt(retention, duration, short ? Math.min(duration / 3, 15) : 30) : null,
      views7: firstWeekViews(db, v.youtubeId, v.publishedAt, today),
    };
    return {
      youtubeId: v.youtubeId, title: v.title, short, project: v.project,
      traits: videoTraits({ title: v.title, durationSeconds: v.durationSeconds, short }, manifest?.techniques, declared),
      metrics,
    };
  });
};

export const channelIntelligence = (db: StudioDb) => {
  const records = videoRecords(db);
  return { records, insights: computeInsights(records), baselines: baselines(records) };
};
