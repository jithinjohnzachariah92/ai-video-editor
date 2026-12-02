/**
 * The analytics sync: brings the channel's numbers into the studio database.
 *
 *  1. the channel's videos (Data API): every video, with lifetime counters; uploads link to their project
 *  2. per video, from its publish day (later: the last synced day minus SETTLE_DAYS, because YouTube
 *     revises recent days): daily views, engaged views, watch time, average view duration and %,
 *     likes, comments, shares, subscribers gained
 *  3. per video, at most once a day: the retention curve, traffic sources and YouTube search terms
 *  4. thumbnail impressions and CTR: the Reporting API's daily reach reports (job created once; each
 *     report read once)
 *
 * One video's or one report's failure is recorded as a problem and the rest carries on; a missing
 * permission or a disabled API stops just the parts that need it, with the fix in the message.
 */
import {
  analyticsReport, ANALYTICS_GOOGLE, channelVideos, createReportingJob, downloadReport, jobReports, REACH_REPORT_TYPE,
  reportingJobs, type AnalyticsEndpoints, type ChannelVideo,
} from "@/server/analytics/analyticsApi";
import {
  getState, lastMetricDay, markReportRead, replaceRetention, replaceSearchTerms, replaceTraffic, reportsRead, setState,
  upsertDaily, upsertReach, upsertVideos, uploadedProjects, type DailyRow, type ReachRow,
} from "@/server/analytics/store";
import type { StudioDb } from "@/server/db/client";
import type { FetchFn } from "@/server/youtube/googleAuth";
import { YouTubeError } from "@/server/youtube/youtubeApi";

/** YouTube keeps revising the last few days; they're read again on every sync. */
export const SETTLE_DAYS = 3;

export const DAILY_METRICS = [
  "views", "engagedViews", "estimatedMinutesWatched", "averageViewDuration", "averageViewPercentage",
  "likes", "comments", "shares", "subscribersGained",
] as const;

export interface SyncProblem { step: string; video?: string; message: string }

export interface SyncResult {
  at: string;
  finishedAt: string;
  ok: boolean;
  videos: number;
  dailyRows: number;
  reachRows: number;
  reportsRead: number;
  problems: SyncProblem[];
  /** Analytics need a permission the sign-in doesn't have yet: reconnect. */
  needsReconnect: boolean;
}

export const LAST_SYNC_KEY = "analytics:last-sync";
export const REACH_JOB_KEY = "analytics:reach-job";
const refreshedKey = (youtubeId: string) => `analytics:per-video-refreshed:${youtubeId}`;

const isoDay = (d: Date): string => d.toISOString().slice(0, 10);
const addDays = (day: string, n: number): string => isoDay(new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000));

/** The days to (re-)read for a video: from its publish day, or from the last synced day minus SETTLE_DAYS. */
export const dailyRange = (publishedAt: string | null, lastDay: string | null, today: string): { start: string; end: string } | null => {
  const published = publishedAt ? publishedAt.slice(0, 10) : null;
  if (!published || published > today) return null;
  const from = lastDay ? addDays(lastDay, -SETTLE_DAYS) : published;
  return { start: from < published ? published : from, end: today };
};

const num = (v: string | number | undefined): number | null => (v === undefined || v === null || v === "" ? null : Number(v));

export const toDailyRows = (youtubeId: string, rows: Record<string, string | number>[]): DailyRow[] => rows.map((r) => ({
  youtubeId,
  day: String(r.day),
  views: num(r.views) ?? 0,
  engagedViews: num(r.engagedViews),
  minutesWatched: num(r.estimatedMinutesWatched) ?? 0,
  averageViewDuration: num(r.averageViewDuration),
  averageViewPercentage: num(r.averageViewPercentage),
  likes: num(r.likes),
  comments: num(r.comments),
  shares: num(r.shares),
  subscribersGained: num(r.subscribersGained),
}));

/** channel_reach_basic_a1 CSV: date (YYYYMMDD), channel_id, video_id, video_thumbnail_impressions, video_thumbnail_impressions_ctr. */
export const parseReachCsv = (csv: string): ReachRow[] => {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  if (!header) return [];
  const cols = header.split(",").map((c) => c.trim());
  const at = (name: string) => cols.indexOf(name);
  const [iDate, iVideo, iImp, iCtr] = [at("date"), at("video_id"), at("video_thumbnail_impressions"), at("video_thumbnail_impressions_ctr")];
  if ([iDate, iVideo, iImp, iCtr].some((i) => i < 0)) throw new Error(`unexpected reach report columns: ${header}`);
  return lines.filter(Boolean).map((line) => line.split(",")).map((f) => ({
    youtubeId: f[iVideo],
    day: `${f[iDate].slice(0, 4)}-${f[iDate].slice(4, 6)}-${f[iDate].slice(6, 8)}`,
    impressions: Number(f[iImp]),
    ctr: Number(f[iCtr]),
  })).filter((r) => r.youtubeId && Number.isFinite(r.impressions) && Number.isFinite(r.ctr));
};

/** A report's rows can repeat a video/day across reports (revisions): the newest report wins (upsert). */
export interface SyncDeps {
  getDb: () => StudioDb;
  token: () => Promise<string>;
  fetchFn: FetchFn;
  analyticsAllowed: () => Promise<boolean>;
  endpoints?: AnalyticsEndpoints;
  now?: () => Date;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** A disabled API or a missing permission won't fix itself per video: stop that part of the sync. */
const blocksTheRest = (error: unknown) =>
  error instanceof YouTubeError && (error.status === 401 || error.status === 403) &&
  ["accessNotConfigured", "SERVICE_DISABLED", "insufficientPermissions", "ACCESS_TOKEN_SCOPE_INSUFFICIENT", "forbidden"].includes(error.reason ?? "");

export const runAnalyticsSync = async (deps: SyncDeps): Promise<SyncResult> => {
  const db = deps.getDb();
  const ep = deps.endpoints ?? ANALYTICS_GOOGLE;
  const clock = deps.now ?? (() => new Date());
  const at = clock().toISOString();
  const today = isoDay(clock());
  const problems: SyncProblem[] = [];
  const result: SyncResult = { at, finishedAt: at, ok: false, videos: 0, dailyRows: 0, reachRows: 0, reportsRead: 0, problems, needsReconnect: false };
  const finish = (): SyncResult => {
    result.finishedAt = clock().toISOString();
    result.ok = problems.length === 0;
    setState(db, LAST_SYNC_KEY, result);
    return result;
  };

  let token: string;
  let videos: ChannelVideo[];
  try {
    token = await deps.token();
    videos = await channelVideos(token, deps.fetchFn, ep);
    upsertVideos(db, videos, uploadedProjects(db), at);
    result.videos = videos.length;
  } catch (error) {
    problems.push({ step: "videos", message: message(error) });
    return finish();
  }

  if (!(await deps.analyticsAllowed())) {
    result.needsReconnect = true;
    problems.push({ step: "permission", message: "Analytics need one more permission: click Reconnect on the YouTube account page and allow analytics." });
    return finish();
  }

  // 2 + 3: per video
  let analyticsBlocked: string | null = null;
  for (const video of videos) {
    if (analyticsBlocked) break;
    const range = dailyRange(video.publishedAt, lastMetricDay(db, video.youtubeId), today);
    if (!range) continue;
    const filters = `video==${video.youtubeId}`;
    try {
      const rows = await analyticsReport(token, {
        startDate: range.start, endDate: range.end, dimensions: "day", metrics: DAILY_METRICS.join(","), filters, sort: "day",
      }, deps.fetchFn, ep);
      const daily = toDailyRows(video.youtubeId, rows);
      upsertDaily(db, daily);
      result.dailyRows += daily.length;
    } catch (error) {
      problems.push({ step: "daily", video: video.youtubeId, message: message(error) });
      if (blocksTheRest(error)) analyticsBlocked = message(error);
      continue;
    }

    if (getState<string>(db, refreshedKey(video.youtubeId)) === today) continue;
    const lifetime = { startDate: video.publishedAt!.slice(0, 10), endDate: today };
    const steps: [string, () => Promise<void>][] = [
      ["retention", async () => {
        const rows = await analyticsReport(token, {
          ...lifetime, dimensions: "elapsedVideoTimeRatio", metrics: "audienceWatchRatio,relativeRetentionPerformance", filters,
        }, deps.fetchFn, ep);
        replaceRetention(db, video.youtubeId, rows.map((r) => ({
          youtubeId: video.youtubeId, position: Number(r.elapsedVideoTimeRatio), watchRatio: Number(r.audienceWatchRatio),
          relativePerformance: num(r.relativeRetentionPerformance), capturedOn: today,
        })));
      }],
      ["traffic", async () => {
        const rows = await analyticsReport(token, {
          ...lifetime, dimensions: "insightTrafficSourceType", metrics: "views,estimatedMinutesWatched", filters, sort: "-views",
        }, deps.fetchFn, ep);
        replaceTraffic(db, video.youtubeId, rows.map((r) => ({
          youtubeId: video.youtubeId, source: String(r.insightTrafficSourceType), views: Number(r.views),
          minutesWatched: num(r.estimatedMinutesWatched), capturedOn: today,
        })));
      }],
      ["search terms", async () => {
        const rows = await analyticsReport(token, {
          ...lifetime, dimensions: "insightTrafficSourceDetail", metrics: "views",
          filters: `${filters};insightTrafficSourceType==YT_SEARCH`, sort: "-views", maxResults: "25",
        }, deps.fetchFn, ep);
        replaceSearchTerms(db, video.youtubeId, rows.map((r) => ({
          youtubeId: video.youtubeId, term: String(r.insightTrafficSourceDetail), views: Number(r.views), capturedOn: today,
        })));
      }],
    ];
    let allRead = true;
    for (const [step, run] of steps) {
      try {
        await run();
      } catch (error) {
        allRead = false;
        problems.push({ step, video: video.youtubeId, message: message(error) });
        if (blocksTheRest(error)) { analyticsBlocked = message(error); break; }
      }
    }
    if (allRead) setState(db, refreshedKey(video.youtubeId), today);
  }

  // 4: reach (impressions, CTR) from the Reporting API
  try {
    let jobId = getState<string>(db, REACH_JOB_KEY);
    if (!jobId) {
      const existing = (await reportingJobs(token, deps.fetchFn, ep)).find((j) => j.reportTypeId === REACH_REPORT_TYPE);
      jobId = (existing ?? (await createReportingJob(token, REACH_REPORT_TYPE, deps.fetchFn, ep))).id;
      setState(db, REACH_JOB_KEY, jobId);
    }
    const reports = await jobReports(token, jobId, deps.fetchFn, ep);
    const done = reportsRead(db, reports.map((r) => r.id));
    // oldest first, so a revised day from a newer report overwrites the older reading
    for (const report of reports.filter((r) => !done.has(r.id)).sort((a, b) => a.createTime.localeCompare(b.createTime))) {
      try {
        const rows = parseReachCsv(await downloadReport(token, report.downloadUrl, deps.fetchFn));
        upsertReach(db, rows);
        markReportRead(db, report.id, report.startTime, rows.length, at);
        result.reachRows += rows.length;
        result.reportsRead += 1;
      } catch (error) {
        problems.push({ step: "reach report", message: `${report.startTime.slice(0, 10)}: ${message(error)}` });
        if (blocksTheRest(error)) break;
      }
    }
  } catch (error) {
    if (error instanceof YouTubeError && error.status === 404) setState(db, REACH_JOB_KEY, null); // the job is gone: make it again next time
    problems.push({ step: "reach", message: message(error) });
  }

  return finish();
};
