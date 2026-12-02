/**
 * Shorts posted from the YouTube app (to add a trending sound there): the version without music the
 * toolkit made (export/<name>.app.mp4, `ave render --for-app`), and finding the posted short among the
 * channel's synced videos so its numbers count for the project. The studio suggests; the creator links.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { channelVideoRows, linkVideo, videoRow } from "@/server/analytics/store";
import { isShort } from "@/server/analytics/views";
import type { StudioDb } from "@/server/db/client";
import { paths, projectWorkingDir } from "@/server/workspace/paths";

export interface AppVersion { path: string; madeAt: string; bytes: number; durationSeconds: number | null }

export const appVersion = (project: string): AppVersion | null => {
  const path = join(paths().export, `${project}.app.mp4`);
  let stats;
  try {
    stats = statSync(path);
  } catch {
    return null;
  }
  const dir = join(projectWorkingDir(project), "app");
  let duration: number | null = null;
  try {
    const newest = readdirSync(dir).filter((n) => n.endsWith(".manifest.json")).sort().at(-1);
    if (newest) duration = (JSON.parse(readFileSync(join(dir, newest), "utf8")) as { output?: { duration?: number } }).output?.duration ?? null;
  } catch { /* no manifest: the length is unknown */ }
  return { path, madeAt: stats.mtime.toISOString(), bytes: stats.size, durationSeconds: duration };
};

/** Seconds of difference allowed between the app version and the posted short (the app may trim a frame or two). */
const LENGTH_SLACK = 3;
const EARLY_SLACK_MS = 6 * 3600_000;

/** Unlinked Shorts on the channel that could be this project's app post, best guesses first. */
export const linkCandidates = (db: StudioDb, project: string, app: AppVersion | null, now = new Date()) => {
  const since = app ? Date.parse(app.madeAt) - EARLY_SLACK_MS : now.getTime() - 30 * 86_400_000;
  return channelVideoRows(db)
    .filter((v) => !v.project && isShort(v) && v.publishedAt && Date.parse(v.publishedAt) >= since)
    .map((v) => ({ ...v, lengthMatches: app?.durationSeconds != null && v.durationSeconds != null ? Math.abs(app.durationSeconds - v.durationSeconds) <= LENGTH_SLACK : null }))
    .sort((a, b) => Number(b.lengthMatches === true) - Number(a.lengthMatches === true) || (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
};

export class LinkRefused extends Error {}

/** Link a channel video to a project (or unlink with null); refuses a video linked to another project. */
export const linkPostedVideo = (db: StudioDb, project: string, youtubeId: string, link: boolean): void => {
  const video = videoRow(db, youtubeId);
  if (!video) throw new LinkRefused(`${youtubeId} isn't a synced video of the channel: sync analytics first.`);
  if (link && video.project && video.project !== project) throw new LinkRefused(`That video is already linked to ${video.project}.`);
  if (!link && video.project !== project) return;
  linkVideo(db, youtubeId, link ? project : null);
};
