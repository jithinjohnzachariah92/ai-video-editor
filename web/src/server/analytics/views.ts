/**
 * Analytics as the pages (and the agents' tools) read them: the channel over a recent window, and one
 * video in full, placed against its own edit when the studio made it (the shots and chapters of the
 * exact render that was uploaded).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { and, eq, gte, sql } from "drizzle-orm";

import {
  biggestDrops, factTally, median, retentionLessons, shotFacts, shotSpans, stillWatchingAt, weakStretches,
  type Chapter, type ShotSpan, type ShotSpec, type VideoForLessons,
} from "@/lib/retention";
import {
  channelVideoRows, dailyOf, reachOf, retentionOf, searchTermsOf, trafficOf, videoRow, videoTotals,
} from "@/server/analytics/store";
import type { StudioDb } from "@/server/db/client";
import { uploads, ytDailyMetrics, ytReachDaily } from "@/server/db/schema";
import { paths } from "@/server/workspace/paths";

const dayStart = (days: number, today = new Date()) => new Date(today.getTime() - days * 86_400_000).toISOString().slice(0, 10);

/** Shorts: vertical (from the file) or, when YouTube didn't say, up to 3 minutes. */
export const isShort = (v: { vertical: boolean | null; durationSeconds: number | null }): boolean =>
  v.vertical ?? ((v.durationSeconds ?? Infinity) <= 180);

export const channelOverview = (db: StudioDb, days = 28) => {
  const since = dayStart(days);
  const d = db.select({
    views: sql<number>`coalesce(sum(${ytDailyMetrics.views}), 0)`,
    minutes: sql<number>`coalesce(sum(${ytDailyMetrics.minutesWatched}), 0)`,
    subscribers: sql<number>`coalesce(sum(${ytDailyMetrics.subscribersGained}), 0)`,
  }).from(ytDailyMetrics).where(gte(ytDailyMetrics.day, since)).get();
  const r = db.select({
    impressions: sql<number>`coalesce(sum(${ytReachDaily.impressions}), 0)`,
    ctr: sql<number | null>`sum(${ytReachDaily.ctr} * ${ytReachDaily.impressions}) / nullif(sum(${ytReachDaily.impressions}), 0)`,
  }).from(ytReachDaily).where(gte(ytReachDaily.day, since)).get();
  const totals = videoTotals(db);
  const videos = channelVideoRows(db).map((v) => {
    const t = totals.get(v.youtubeId);
    return {
      ...v,
      short: isShort(v),
      viewedPct: t?.viewedPct ?? null,
      impressions: t?.impressions ?? null,
      ctr: t?.ctr ?? null,
      minutes: t?.minutes ?? null,
    };
  });
  return { days, since, views: d?.views ?? 0, watchHours: (d?.minutes ?? 0) / 60, subscribers: d?.subscribers ?? 0,
    impressions: r?.impressions ?? 0, ctr: r?.ctr ?? null, videos };
};

/** A render manifest shot: `length` is seconds on screen (speed already applied). */
interface ManifestShot { index: number; clip: string; length: number; speed?: number; text?: string[] }
interface Manifest {
  run_id: string;
  output?: { duration?: number };
  shots?: ManifestShot[];
  chapters?: Chapter[];
  techniques?: Record<string, unknown>;
  storyboard?: { shots?: ShotSpec[] };
}

/** The manifest of the render that became this YouTube video (its upload's run), if the studio made it. */
export const uploadedManifest = (db: StudioDb, youtubeId: string, project: string | null): Manifest | null => {
  if (!project) return null;
  const run = db.select({ runId: uploads.runId }).from(uploads)
    .where(and(eq(uploads.youtubeId, youtubeId), eq(uploads.status, "done"))).get()?.runId;
  if (!run) return null;
  try {
    return JSON.parse(readFileSync(join(paths().projects, project, "renders", `${run}.manifest.json`), "utf8")) as Manifest;
  } catch {
    return null;
  }
};

export const videoAnalytics = (db: StudioDb, youtubeId: string) => {
  const video = videoRow(db, youtubeId);
  if (!video) return null;
  const manifest = uploadedManifest(db, youtubeId, video.project);
  const duration = manifest?.output?.duration ?? video.durationSeconds ?? 0;
  const spans: ShotSpan[] = manifest?.shots ? shotSpans(manifest.shots) : [];
  const chapters = manifest?.chapters ?? [];
  const retention = retentionOf(db, youtubeId);
  const totals = videoTotals(db).get(youtubeId) ?? null;
  return {
    video: { ...video, short: isShort(video) },
    totals,
    daily: dailyOf(db, youtubeId),
    reach: reachOf(db, youtubeId),
    retention,
    traffic: trafficOf(db, youtubeId),
    searchTerms: searchTermsOf(db, youtubeId),
    duration,
    chapters,
    shots: spans,
    techniques: manifest?.techniques ?? null,
    drops: retention.length ? biggestDrops(retention, duration, spans, chapters, 3) : [],
    /** Where viewers left faster than for similar videos (the relative curve), with what the storyboard says about those shots. */
    weakStretches: retention.length ? weakStretchesWithFacts(retention, duration, spans, chapters, manifest?.storyboard?.shots ?? [], isShort(video)) : [],
    /** Share of starting viewers still watching at 30 s (or a third of a short): the hook's result. */
    hookHold: retention.length ? stillWatchingAt(retention, duration, isShort(video) ? Math.min(duration / 3, 15) : 30) : null,
  };
};

export type VideoAnalytics = NonNullable<ReturnType<typeof videoAnalytics>>;

const openingOf = (short: boolean, duration: number): number => (short ? Math.min(duration / 3, 15) : 30);

const weakStretchesWithFacts = (retention: Parameters<typeof weakStretches>[0], duration: number, spans: ShotSpan[],
  chapters: Chapter[], specs: ShotSpec[], short: boolean) => {
  const typical = median(spans.map((s) => s.end - s.start));
  return weakStretches(retention, duration, spans, chapters, { openingSeconds: openingOf(short, duration) }).map((w) => ({
    ...w,
    facts: w.shots.map((s) => ({ shot: s.index + 1, length: s.end - s.start,
      facts: shotFacts(specs[s.index] ?? {}, s.end - s.start, typical, s.index ? specs[s.index - 1] ?? null : null) })),
  }));
};

/** Every studio-made video with a retention curve and the manifest of the render that was uploaded. */
export const studioVideosForLessons = (db: StudioDb): VideoForLessons[] =>
  channelVideoRows(db).flatMap((v) => {
    const manifest = uploadedManifest(db, v.youtubeId, v.project);
    const retention = retentionOf(db, v.youtubeId);
    if (!manifest?.shots?.length || !retention.length) return [];
    return [{ youtubeId: v.youtubeId, title: v.title, short: isShort(v), duration: manifest.output?.duration ?? v.durationSeconds ?? 0,
      retention, spans: shotSpans(manifest.shots), specs: manifest.storyboard?.shots ?? [] }];
  });

/** What the creator's own videos say about the kinds of shots in their weak stretches, kind by kind. */
export const retentionLessonsOf = (db: StudioDb, short: boolean) => {
  const videos = studioVideosForLessons(db).filter((v) => v.short === short);
  return { ...factTally(videos), lessons: retentionLessons(videos) };
};

/** YouTube's traffic source codes in plain words. */
export const TRAFFIC_LABELS: Record<string, string> = {
  YT_SEARCH: "YouTube search", SUBSCRIBER: "Subscribers / home", RELATED_VIDEO: "Suggested videos", BROWSE: "Browse features",
  SHORTS: "Shorts feed", EXT_URL: "External sites", NO_LINK_OTHER: "Direct or unknown", YT_CHANNEL: "Channel pages",
  PLAYLIST: "Playlists", NOTIFICATION: "Notifications", YT_OTHER_PAGE: "Other YouTube pages", END_SCREEN: "End screens",
  HASHTAGS: "Hashtag pages", SOUND_PAGE: "Sound pages", VIDEO_REMIXES: "Remixes", ANNOTATION: "Cards and annotations",
  CAMPAIGN_CARD: "Campaign cards", LIVE_REDIRECT: "Live redirects", PRODUCT_PAGE: "Product pages", ADVERTISING: "Ads",
};
