/**
 * The YouTube calls behind analytics (all read-only), with injectable endpoints so tests use a fake:
 *   Data API       the channel's videos: uploads playlist -> video details (1 quota unit per 50 videos)
 *   Analytics API  targeted reports: daily metrics, retention, traffic sources, search terms
 *   Reporting API  daily bulk reports: thumbnail impressions and CTR (channel_reach_basic_a1), which
 *                  the Analytics API doesn't offer. A job is created once; YouTube then posts one report
 *                  a day (and the 30 days before the job within about two days).
 */
import type { FetchFn } from "@/server/youtube/googleAuth";
import { guarded, toError } from "@/server/youtube/youtubeApi";

export interface AnalyticsEndpoints {
  data: string;
  analytics: string;
  reporting: string;
}

export const ANALYTICS_GOOGLE: AnalyticsEndpoints = {
  data: "https://www.googleapis.com/youtube/v3",
  analytics: "https://youtubeanalytics.googleapis.com/v2",
  reporting: "https://youtubereporting.googleapis.com/v1",
};

export const REACH_REPORT_TYPE = "channel_reach_basic_a1";

const getJson = async <T>(url: string, token: string, fetchFn: FetchFn, init: RequestInit = {}): Promise<T> => {
  const response = await guarded(() => fetchFn(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) } }));
  if (!response.ok) throw await toError(response);
  return (await response.json()) as T;
};

/** ISO 8601 duration (PT1H2M3S) in seconds. */
export const durationSeconds = (iso: string | undefined): number | null => {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(iso ?? "");
  if (!m) return null;
  const [, d, h, min, s] = m;
  return Number(d ?? 0) * 86400 + Number(h ?? 0) * 3600 + Number(min ?? 0) * 60 + Number(s ?? 0);
};

export interface ChannelVideo {
  youtubeId: string;
  title: string;
  description: string;
  publishedAt: string | null;
  durationSeconds: number | null;
  vertical: boolean | null;
  privacy: string | null;
  /** When a private video is scheduled to go public (status.publishAt), if it is. */
  publishAt: string | null;
  thumbnailUrl: string | null;
  viewCount: number | null;
  likeCount: number | null;
  commentCount: number | null;
}

interface VideoResource {
  id: string;
  snippet?: { title?: string; description?: string; publishedAt?: string; thumbnails?: Record<string, { url?: string }> };
  contentDetails?: { duration?: string };
  status?: { privacyStatus?: string; publishAt?: string };
  statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
  fileDetails?: { videoStreams?: { widthPixels?: number; heightPixels?: number; rotation?: string }[] };
}

const count = (value: string | undefined): number | null => (value === undefined ? null : Number(value));

export const toChannelVideo = (v: VideoResource): ChannelVideo => {
  const stream = v.fileDetails?.videoStreams?.[0];
  const rotated = stream?.rotation === "clockwise" || stream?.rotation === "counterClockwise";
  const w = rotated ? stream?.heightPixels : stream?.widthPixels;
  const h = rotated ? stream?.widthPixels : stream?.heightPixels;
  const thumbs = v.snippet?.thumbnails ?? {};
  return {
    youtubeId: v.id,
    title: v.snippet?.title ?? v.id,
    description: v.snippet?.description ?? "",
    publishedAt: v.snippet?.publishedAt ?? null,
    durationSeconds: durationSeconds(v.contentDetails?.duration),
    vertical: w && h ? h > w : null,
    privacy: v.status?.privacyStatus ?? null,
    publishAt: v.status?.publishAt ?? null,
    thumbnailUrl: thumbs.medium?.url ?? thumbs.high?.url ?? thumbs.default?.url ?? null,
    viewCount: count(v.statistics?.viewCount),
    likeCount: count(v.statistics?.likeCount),
    commentCount: count(v.statistics?.commentCount),
  };
};

/** Every video on the signed-in channel (private and unlisted included). */
export const channelVideos = async (token: string, fetchFn: FetchFn, ep: AnalyticsEndpoints = ANALYTICS_GOOGLE): Promise<ChannelVideo[]> => {
  const channel = await getJson<{ items?: { contentDetails?: { relatedPlaylists?: { uploads?: string } } }[] }>(
    `${ep.data}/channels?part=contentDetails&mine=true`, token, fetchFn);
  const uploads = channel.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!uploads) return [];
  const ids: string[] = [];
  let page: string | undefined;
  do {
    const data = await getJson<{ items?: { contentDetails?: { videoId?: string } }[]; nextPageToken?: string }>(
      `${ep.data}/playlistItems?part=contentDetails&maxResults=50&playlistId=${encodeURIComponent(uploads)}${page ? `&pageToken=${page}` : ""}`,
      token, fetchFn);
    for (const item of data.items ?? []) if (item.contentDetails?.videoId) ids.push(item.contentDetails.videoId);
    page = data.nextPageToken;
  } while (page);
  const videos: ChannelVideo[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50).join(",");
    const data = await getJson<{ items?: VideoResource[] }>(
      `${ep.data}/videos?part=snippet,contentDetails,status,statistics,fileDetails&id=${batch}`, token, fetchFn);
    videos.push(...(data.items ?? []).map(toChannelVideo));
  }
  return videos;
};

export interface ReportTable {
  columnHeaders: { name: string }[];
  rows?: (string | number)[][];
}

/** One Analytics API report as rows of named values. */
export const analyticsReport = async (token: string, params: Record<string, string>, fetchFn: FetchFn,
  ep: AnalyticsEndpoints = ANALYTICS_GOOGLE): Promise<Record<string, string | number>[]> => {
  const query = new URLSearchParams({ ids: "channel==MINE", ...params });
  const table = await getJson<ReportTable>(`${ep.analytics}/reports?${query}`, token, fetchFn);
  const names = table.columnHeaders.map((c) => c.name);
  return (table.rows ?? []).map((row) => Object.fromEntries(names.map((n, i) => [n, row[i]])));
};

export interface ReportingJob { id: string; reportTypeId: string }
export interface ReportFile { id: string; startTime: string; endTime: string; createTime: string; downloadUrl: string }

export const reportingJobs = async (token: string, fetchFn: FetchFn, ep: AnalyticsEndpoints = ANALYTICS_GOOGLE): Promise<ReportingJob[]> =>
  (await getJson<{ jobs?: ReportingJob[] }>(`${ep.reporting}/jobs`, token, fetchFn)).jobs ?? [];

export const createReportingJob = async (token: string, reportTypeId: string, fetchFn: FetchFn,
  ep: AnalyticsEndpoints = ANALYTICS_GOOGLE): Promise<ReportingJob> =>
  getJson<ReportingJob>(`${ep.reporting}/jobs`, token, fetchFn, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reportTypeId, name: `Creator Studio ${reportTypeId}` }),
  });

export const jobReports = async (token: string, jobId: string, fetchFn: FetchFn, ep: AnalyticsEndpoints = ANALYTICS_GOOGLE): Promise<ReportFile[]> => {
  const reports: ReportFile[] = [];
  let page: string | undefined;
  do {
    const data = await getJson<{ reports?: ReportFile[]; nextPageToken?: string }>(
      `${ep.reporting}/jobs/${encodeURIComponent(jobId)}/reports${page ? `?pageToken=${page}` : ""}`, token, fetchFn);
    reports.push(...(data.reports ?? []));
    page = data.nextPageToken;
  } while (page);
  return reports;
};

/** A report's CSV (the download URL is on Google's own host and needs the same sign-in). */
export const downloadReport = async (token: string, url: string, fetchFn: FetchFn): Promise<string> => {
  if (!/^https:\/\/([a-z0-9-]+\.)*(googleapis|google|youtube)\.com\//.test(url) && !url.startsWith("http://localhost")) {
    throw new Error(`refusing to download a report from ${new URL(url).host}`);
  }
  const response = await guarded(() => fetchFn(url, { headers: { Authorization: `Bearer ${token}` } }));
  if (!response.ok) throw await toError(response);
  return response.text();
};
