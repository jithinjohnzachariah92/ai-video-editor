/**
 * What works beyond the channel: for a topic ("london christmas lights", "family vlog uk"), the recent
 * videos that did far better than their channel's size ("outliers"). A search costs 100 of the Google
 * project's 10,000 daily quota units, so results are cached for a day per query and searches are capped
 * per day (DAILY_SEARCHES). Only public facts are kept: titles, channels, counts, dates and thumbnail URLs.
 */
import { createHash } from "node:crypto";

import { desc, like } from "drizzle-orm";

import { ANALYTICS_GOOGLE, durationSeconds, type AnalyticsEndpoints } from "@/server/analytics/analyticsApi";
import { getState, setState } from "@/server/analytics/store";
import type { StudioDb } from "@/server/db/client";
import { syncState } from "@/server/db/schema";
import type { FetchFn } from "@/server/youtube/googleAuth";
import { guarded, toError } from "@/server/youtube/youtubeApi";

export const DAILY_SEARCHES = 20;
const CACHE_MS = 24 * 3600_000;

export interface NicheQuery {
  query: string;
  /** shorts: under 4 minutes (YouTube's "short" duration filter); videos: 4 minutes and over. */
  kind: "shorts" | "videos";
  /** How far back to look. */
  days: number;
  region?: string;
}

export interface Outlier {
  youtubeId: string;
  title: string;
  channel: string;
  publishedAt: string;
  durationSeconds: number | null;
  views: number;
  subscribers: number | null;
  /** Views per subscriber (subscribers floored at 1,000 so tiny channels don't dominate on luck). */
  outlierScore: number;
  viewsPerDay: number;
  thumbnailUrl: string | null;
  url: string;
}

export interface NicheResult { query: NicheQuery; at: string; outliers: Outlier[]; cached: boolean }

const pacificDay = (d = new Date()) => new Date(d.toLocaleString("en-US", { timeZone: "America/Los_Angeles" })).toISOString().slice(0, 10);

const get = async <T>(url: string, token: string, fetchFn: FetchFn): Promise<T> => {
  const response = await guarded(() => fetchFn(url, { headers: { Authorization: `Bearer ${token}` } }));
  if (!response.ok) throw await toError(response);
  return (await response.json()) as T;
};

export class SearchBudgetUsed extends Error {
  constructor() {
    super(`The studio's ${DAILY_SEARCHES} niche searches for today are used (each costs 100 of YouTube's 10,000 daily units); it resets at midnight Pacific time.`);
  }
}

export const scoreOutliers = (items: Omit<Outlier, "outlierScore" | "viewsPerDay">[], now: Date): Outlier[] => items.map((v) => {
  const ageDays = Math.max(1, (now.getTime() - Date.parse(v.publishedAt)) / 86_400_000);
  return { ...v, outlierScore: v.views / Math.max(1000, v.subscribers ?? 1000), viewsPerDay: v.views / ageDays };
}).sort((a, b) => b.outlierScore - a.outlierScore);

export const nicheResearch = async (db: StudioDb, q: NicheQuery, deps: { token: () => Promise<string>; fetchFn: FetchFn; endpoints?: AnalyticsEndpoints; now?: () => Date }):
  Promise<NicheResult> => {
  const now = deps.now?.() ?? new Date();
  const query = { ...q, query: q.query.trim().slice(0, 100), days: Math.min(365, Math.max(7, Math.round(q.days))), region: q.region ?? "GB" };
  if (!query.query) throw new Error("Say what to search for.");
  const key = `niche:${createHash("sha256").update(JSON.stringify(query).toLowerCase()).digest("hex").slice(0, 16)}`;
  const cached = getState<NicheResult>(db, key);
  if (cached && now.getTime() - Date.parse(cached.at) < CACHE_MS) return { ...cached, cached: true };

  const budgetKey = `niche-budget:${pacificDay(now)}`;
  const used = getState<number>(db, budgetKey) ?? 0;
  if (used >= DAILY_SEARCHES) throw new SearchBudgetUsed();
  setState(db, budgetKey, used + 1);

  const ep = deps.endpoints ?? ANALYTICS_GOOGLE;
  const token = await deps.token();
  const after = new Date(now.getTime() - query.days * 86_400_000).toISOString();
  const params = new URLSearchParams({
    part: "snippet", type: "video", q: query.query, order: "viewCount", publishedAfter: after, maxResults: "25",
    regionCode: query.region, relevanceLanguage: "en", videoDuration: query.kind === "shorts" ? "short" : "medium",
  });
  const search = await get<{ items?: { id?: { videoId?: string } }[] }>(`${ep.data}/search?${params}`, token, deps.fetchFn);
  const ids = (search.items ?? []).map((i) => i.id?.videoId).filter((id): id is string => Boolean(id));
  if (!ids.length) {
    const empty = { query, at: now.toISOString(), outliers: [], cached: false };
    setState(db, key, empty);
    return empty;
  }
  const videos = await get<{ items?: { id: string; snippet?: { title?: string; channelId?: string; channelTitle?: string; publishedAt?: string; thumbnails?: Record<string, { url?: string }> }; statistics?: { viewCount?: string }; contentDetails?: { duration?: string } }[] }>(
    `${ep.data}/videos?part=snippet,statistics,contentDetails&id=${ids.join(",")}`, token, deps.fetchFn);
  const channelIds = [...new Set((videos.items ?? []).map((v) => v.snippet?.channelId).filter((c): c is string => Boolean(c)))];
  const channels = channelIds.length
    ? await get<{ items?: { id: string; statistics?: { subscriberCount?: string; hiddenSubscriberCount?: boolean } }[] }>(
      `${ep.data}/channels?part=statistics&id=${channelIds.join(",")}`, token, deps.fetchFn)
    : { items: [] };
  const subs = new Map((channels.items ?? []).map((c) => [c.id, c.statistics?.hiddenSubscriberCount ? null : Number(c.statistics?.subscriberCount ?? NaN)]));
  const outliers = scoreOutliers((videos.items ?? []).map((v) => ({
    youtubeId: v.id,
    title: v.snippet?.title ?? v.id,
    channel: v.snippet?.channelTitle ?? "",
    publishedAt: v.snippet?.publishedAt ?? now.toISOString(),
    durationSeconds: durationSeconds(v.contentDetails?.duration),
    views: Number(v.statistics?.viewCount ?? 0),
    subscribers: Number.isFinite(subs.get(v.snippet?.channelId ?? "")) ? subs.get(v.snippet?.channelId ?? "")! : null,
    thumbnailUrl: v.snippet?.thumbnails?.medium?.url ?? v.snippet?.thumbnails?.default?.url ?? null,
    url: `https://www.youtube.com/watch?v=${v.id}`,
  })), now).slice(0, 10);
  const result = { query, at: now.toISOString(), outliers, cached: false };
  setState(db, key, result);
  return result;
};

/** The most recent niche searches still in the cache, without spending any quota: for the growth brief. */
export const recentNiche = (db: StudioDb, limit = 3, now = new Date()): NicheResult[] =>
  db.select({ value: syncState.value }).from(syncState).where(like(syncState.key, "niche:%"))
    .orderBy(desc(syncState.updatedAt)).limit(limit * 3).all()
    .map((r) => r.value as NicheResult)
    .filter((r) => r && Array.isArray(r.outliers) && r.outliers.length && now.getTime() - Date.parse(r.at) < 7 * CACHE_MS)
    .slice(0, limit);
