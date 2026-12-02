/**
 * Trending music for shorts, and each short's sound plan.
 *
 * YouTube publishes no list of trending Shorts sounds, and its upload API can't attach them: the sound is
 * added in the YouTube app when the short is posted (render the version without music: ave render
 * --for-app). What the studio can read is YouTube's chart of the most popular music videos in a region
 * (videos.list chart=mostPopular, category 10 Music: 1 quota unit), cached a day. The agent adds web
 * research for what's trending on Shorts and the song's tempo (BPM), and records its pick as the short's
 * sound plan (projects/<name>/sound_plan.json). Nothing here downloads or plays the songs.
 */
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { ANALYTICS_GOOGLE, durationSeconds, type AnalyticsEndpoints } from "@/server/analytics/analyticsApi";
import { getState, setState } from "@/server/analytics/store";
import type { StudioDb } from "@/server/db/client";
import type { FetchFn } from "@/server/youtube/googleAuth";
import { guarded, toError } from "@/server/youtube/youtubeApi";
import { paths } from "@/server/workspace/paths";

const CACHE_MS = 24 * 3600_000;

export interface ChartSong {
  rank: number;
  title: string;
  channel: string;
  views: number;
  publishedAt: string;
  durationSeconds: number | null;
  url: string;
}

export interface MusicChart { region: string; at: string; songs: ChartSong[]; cached: boolean }

export const musicChart = async (db: StudioDb, region: string, deps: { token: () => Promise<string>; fetchFn: FetchFn; endpoints?: AnalyticsEndpoints; now?: () => Date }):
  Promise<MusicChart> => {
  const code = /^[A-Z]{2}$/.test(region.toUpperCase()) ? region.toUpperCase() : "GB";
  const now = deps.now?.() ?? new Date();
  const key = `music-chart:${code}`;
  const cached = getState<MusicChart>(db, key);
  if (cached && now.getTime() - Date.parse(cached.at) < CACHE_MS) return { ...cached, cached: true };
  const ep = deps.endpoints ?? ANALYTICS_GOOGLE;
  const token = await deps.token();
  const url = `${ep.data}/videos?part=snippet,statistics,contentDetails&chart=mostPopular&videoCategoryId=10&regionCode=${code}&maxResults=50`;
  const response = await guarded(() => deps.fetchFn(url, { headers: { Authorization: `Bearer ${token}` } }));
  if (!response.ok) throw await toError(response);
  const data = (await response.json()) as { items?: { id: string; snippet?: { title?: string; channelTitle?: string; publishedAt?: string }; statistics?: { viewCount?: string }; contentDetails?: { duration?: string } }[] };
  const chart: MusicChart = {
    region: code, at: now.toISOString(), cached: false,
    songs: (data.items ?? []).map((v, i) => ({
      rank: i + 1, title: v.snippet?.title ?? v.id, channel: v.snippet?.channelTitle ?? "", views: Number(v.statistics?.viewCount ?? 0),
      publishedAt: v.snippet?.publishedAt ?? "", durationSeconds: durationSeconds(v.contentDetails?.duration), url: `https://www.youtube.com/watch?v=${v.id}`,
    })),
  };
  setState(db, key, chart);
  return chart;
};

/** A short's chosen sound, added in the YouTube app when posting. */
export interface SoundPlan {
  title: string;
  artist: string;
  /** Where the creator can hear it (a YouTube link, or the sound's page). */
  url?: string;
  bpm: number;
  beatsPerCut: number;
  /** Which part of the song to pick in the app, e.g. "the chorus, from 0:45". */
  section: string;
  /** Why this sound fits this short, with the finding or trend behind it. */
  why: string;
  /** chart = YouTube's popular music chart; research = found on the web (with its source in `why`). */
  source: "chart" | "research";
  decidedAt: string;
}

const planFile = (project: string) => join(paths().projects, project, "sound_plan.json");

export const readSoundPlan = (project: string): SoundPlan | null => {
  try {
    return JSON.parse(readFileSync(planFile(project), "utf8")) as SoundPlan;
  } catch {
    return null;
  }
};

export const soundPlanProblems = (p: Partial<SoundPlan>): string[] => [
  ...(!p.title?.trim() ? ["title is required"] : []),
  ...(!p.artist?.trim() ? ["artist is required"] : []),
  ...(typeof p.bpm !== "number" || p.bpm < 40 || p.bpm > 220 ? ["bpm must be a number between 40 and 220"] : []),
  ...(typeof p.beatsPerCut !== "number" || !Number.isInteger(p.beatsPerCut) || p.beatsPerCut < 1 || p.beatsPerCut > 16 ? ["beats per cut must be a whole number from 1 to 16"] : []),
  ...(!p.section?.trim() ? ["say which part of the song to use (section)"] : []),
  ...(!p.why?.trim() ? ["say why it fits (why)"] : []),
  ...(p.url && !/^https:\/\//.test(p.url) ? ["url must be an https link"] : []),
  ...(p.source !== "chart" && p.source !== "research" ? ["source must be chart or research"] : []),
];

export const saveSoundPlan = (project: string, plan: Omit<SoundPlan, "decidedAt">, at = new Date().toISOString()): string[] => {
  const problems = soundPlanProblems(plan);
  if (problems.length) return problems;
  const tmp = `${planFile(project)}.part`;
  writeFileSync(tmp, `${JSON.stringify({ ...plan, decidedAt: at }, null, 1)}\n`);
  renameSync(tmp, planFile(project));
  return [];
};
