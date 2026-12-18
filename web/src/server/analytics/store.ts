/**
 * Reading and writing the analytics tables (schema.ts, "YouTube analytics"). Everything is keyed by the
 * YouTube video id; writes are idempotent, so a sync can be repeated or cut off at any point.
 */
import { and, desc, eq, inArray, max, sql } from "drizzle-orm";

import type { StudioDb } from "@/server/db/client";
import {
  syncState, uploads, projects, ytDailyMetrics, ytReachDaily, ytReportsRead, ytRetention, ytSearchTerms, ytTraffic, ytVideos,
} from "@/server/db/schema";
import type { ChannelVideo } from "@/server/analytics/analyticsApi";

export type DailyRow = typeof ytDailyMetrics.$inferInsert;
export type ReachRow = typeof ytReachDaily.$inferInsert;

/** Which studio project each uploaded video came from (from finished uploads). */
export const uploadedProjects = (db: StudioDb): Map<string, string> => new Map(
  db.select({ youtubeId: uploads.youtubeId, project: projects.name }).from(uploads)
    .innerJoin(projects, eq(uploads.projectId, projects.id))
    .where(eq(uploads.status, "done")).all()
    .filter((r): r is { youtubeId: string; project: string } => Boolean(r.youtubeId))
    .map((r) => [r.youtubeId, r.project]),
);

/** Refresh the channel's videos; a link to a project, once made, is kept. */
export const upsertVideos = (db: StudioDb, videos: ChannelVideo[], links: Map<string, string>, at: string): void => {
  for (const v of videos) {
    const row = { ...v, project: links.get(v.youtubeId) ?? null, syncedAt: at };
    db.insert(ytVideos).values(row).onConflictDoUpdate({
      target: ytVideos.youtubeId,
      set: {
        title: row.title, description: row.description, publishedAt: row.publishedAt, durationSeconds: row.durationSeconds,
        vertical: row.vertical, privacy: row.privacy, publishAt: row.publishAt, thumbnailUrl: row.thumbnailUrl, viewCount: row.viewCount,
        likeCount: row.likeCount, commentCount: row.commentCount, syncedAt: at,
        project: sql`coalesce(${ytVideos.project}, ${row.project})`,
      },
    }).run();
  }
};

/** Link a video to a project (for shorts posted from the YouTube app). */
export const linkVideo = (db: StudioDb, youtubeId: string, project: string | null): void => {
  db.update(ytVideos).set({ project }).where(eq(ytVideos.youtubeId, youtubeId)).run();
};

export const channelVideoRows = (db: StudioDb) => db.select().from(ytVideos).orderBy(desc(ytVideos.publishedAt)).all();

export const videoRow = (db: StudioDb, youtubeId: string) => db.select().from(ytVideos).where(eq(ytVideos.youtubeId, youtubeId)).get();

export const videosOfProject = (db: StudioDb, project: string) =>
  db.select().from(ytVideos).where(eq(ytVideos.project, project)).orderBy(desc(ytVideos.publishedAt)).all();

export const upsertDaily = (db: StudioDb, rows: DailyRow[]): void => {
  for (const row of rows) {
    const { youtubeId: _id, day: _day, ...values } = row;
    db.insert(ytDailyMetrics).values(row).onConflictDoUpdate({ target: [ytDailyMetrics.youtubeId, ytDailyMetrics.day], set: values }).run();
  }
};

export const lastMetricDay = (db: StudioDb, youtubeId: string): string | null =>
  db.select({ day: max(ytDailyMetrics.day) }).from(ytDailyMetrics).where(eq(ytDailyMetrics.youtubeId, youtubeId)).get()?.day ?? null;

export const dailyOf = (db: StudioDb, youtubeId: string) =>
  db.select().from(ytDailyMetrics).where(eq(ytDailyMetrics.youtubeId, youtubeId)).orderBy(ytDailyMetrics.day).all();

export const upsertReach = (db: StudioDb, rows: ReachRow[]): void => {
  for (const row of rows) {
    db.insert(ytReachDaily).values(row)
      .onConflictDoUpdate({ target: [ytReachDaily.youtubeId, ytReachDaily.day], set: { impressions: row.impressions, ctr: row.ctr } }).run();
  }
};

export const reachOf = (db: StudioDb, youtubeId: string) =>
  db.select().from(ytReachDaily).where(eq(ytReachDaily.youtubeId, youtubeId)).orderBy(ytReachDaily.day).all();

/** Replace a video's per-video reading (retention, traffic or search terms) in one transaction. */
const replaceFor = <T extends { youtubeId: string }>(db: StudioDb, table: typeof ytRetention | typeof ytTraffic | typeof ytSearchTerms,
  youtubeId: string, rows: T[]): void => {
  db.transaction((tx) => {
    tx.delete(table).where(eq(table.youtubeId, youtubeId)).run();
    if (rows.length) tx.insert(table).values(rows as never).run();
  });
};

export const replaceRetention = (db: StudioDb, youtubeId: string, rows: (typeof ytRetention.$inferInsert)[]) =>
  replaceFor(db, ytRetention, youtubeId, rows);
export const replaceTraffic = (db: StudioDb, youtubeId: string, rows: (typeof ytTraffic.$inferInsert)[]) =>
  replaceFor(db, ytTraffic, youtubeId, rows);
export const replaceSearchTerms = (db: StudioDb, youtubeId: string, rows: (typeof ytSearchTerms.$inferInsert)[]) =>
  replaceFor(db, ytSearchTerms, youtubeId, rows);

export const retentionOf = (db: StudioDb, youtubeId: string) =>
  db.select().from(ytRetention).where(eq(ytRetention.youtubeId, youtubeId)).orderBy(ytRetention.position).all();
export const trafficOf = (db: StudioDb, youtubeId: string) =>
  db.select().from(ytTraffic).where(eq(ytTraffic.youtubeId, youtubeId)).orderBy(desc(ytTraffic.views)).all();
export const searchTermsOf = (db: StudioDb, youtubeId: string) =>
  db.select().from(ytSearchTerms).where(eq(ytSearchTerms.youtubeId, youtubeId)).orderBy(desc(ytSearchTerms.views)).all();

export const reportsRead = (db: StudioDb, ids: string[]): Set<string> => ids.length === 0 ? new Set() : new Set(
  db.select({ id: ytReportsRead.reportId }).from(ytReportsRead).where(inArray(ytReportsRead.reportId, ids)).all().map((r) => r.id));

export const markReportRead = (db: StudioDb, reportId: string, startTime: string, rows: number, at: string): void => {
  db.insert(ytReportsRead).values({ reportId, startTime, rows, readAt: at }).onConflictDoNothing().run();
};

export const getState = <T>(db: StudioDb, key: string): T | null =>
  (db.select({ value: syncState.value }).from(syncState).where(eq(syncState.key, key)).get()?.value as T | undefined) ?? null;

export const setState = (db: StudioDb, key: string, value: unknown, at = new Date().toISOString()): void => {
  db.insert(syncState).values({ key, value, updatedAt: at })
    .onConflictDoUpdate({ target: syncState.key, set: { value, updatedAt: at } }).run();
};

/** Totals per video across all synced days (views, watch time) and reach (impressions, CTR weighted by impressions). */
export const videoTotals = (db: StudioDb) => {
  const daily = db.select({
    youtubeId: ytDailyMetrics.youtubeId,
    views: sql<number>`sum(${ytDailyMetrics.views})`,
    minutes: sql<number>`sum(${ytDailyMetrics.minutesWatched})`,
    likes: sql<number>`sum(coalesce(${ytDailyMetrics.likes}, 0))`,
    comments: sql<number>`sum(coalesce(${ytDailyMetrics.comments}, 0))`,
    shares: sql<number>`sum(coalesce(${ytDailyMetrics.shares}, 0))`,
    subscribers: sql<number>`sum(coalesce(${ytDailyMetrics.subscribersGained}, 0))`,
    // average % viewed, weighted by views
    viewedPct: sql<number | null>`sum(${ytDailyMetrics.averageViewPercentage} * ${ytDailyMetrics.views}) / nullif(sum(case when ${ytDailyMetrics.averageViewPercentage} is not null then ${ytDailyMetrics.views} end), 0)`,
  }).from(ytDailyMetrics).groupBy(ytDailyMetrics.youtubeId).all();
  const reach = db.select({
    youtubeId: ytReachDaily.youtubeId,
    impressions: sql<number>`sum(${ytReachDaily.impressions})`,
    ctr: sql<number | null>`sum(${ytReachDaily.ctr} * ${ytReachDaily.impressions}) / nullif(sum(${ytReachDaily.impressions}), 0)`,
  }).from(ytReachDaily).groupBy(ytReachDaily.youtubeId).all();
  const byReach = new Map(reach.map((r) => [r.youtubeId, r]));
  return new Map(daily.map((d) => [d.youtubeId, { ...d, impressions: byReach.get(d.youtubeId)?.impressions ?? null, ctr: byReach.get(d.youtubeId)?.ctr ?? null }]));
};

export const hasAnalytics = (db: StudioDb, youtubeId: string): boolean =>
  Boolean(db.select({ one: sql`1` }).from(ytDailyMetrics).where(and(eq(ytDailyMetrics.youtubeId, youtubeId))).limit(1).get());

/** The search that brought the channel the most views (a starting point for niche research), or null. */
export const topSearchTerm = (db: StudioDb): string | null =>
  db.select({ term: ytSearchTerms.term }).from(ytSearchTerms).orderBy(desc(ytSearchTerms.views)).limit(1).get()?.term ?? null;

/**
 * The channel video that stands for a project, one rule for the Content row and the project status:
 * with an upload of its current render, that video only (undefined until a sync has read it: an older upload
 * linked to the project says nothing about the new one); with no upload, the newest video linked to it
 * (a short posted from the YouTube app).
 */
export const projectVideo = (db: StudioDb, project: string, uploadedId: string | null) =>
  uploadedId ? videoRow(db, uploadedId) : videosOfProject(db, project)[0];
