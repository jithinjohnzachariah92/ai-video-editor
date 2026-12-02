/**
 * The channel's past thumbnails, brought into the media workspace so a chat can look at them (Read) and record
 * what each one shows with declare_traits. Without this the studio can only learn from thumbnails it made
 * itself; with it, every past video's thumbnail joins the comparison.
 *
 * Only this channel's own thumbnails are downloaded, from YouTube's public image host, into
 * <AVE_HOME>/analytics/thumbnails (outside the repo). Files are reused once downloaded.
 */
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { DECLARED_TRAITS } from "@/lib/traits";
import { isShort } from "@/server/analytics/views";
import { channelVideoRows, videoTotals } from "@/server/analytics/store";
import { readProjectTraits, videoDeclaredTraits } from "@/server/analytics/intelligence";
import type { StudioDb } from "@/server/db/client";
import { mediaHome } from "@/server/workspace/paths";
import type { FetchFn } from "@/server/youtube/googleAuth";

export const THUMB_BATCH = 12;
const THUMB_TRAITS = Object.keys(DECLARED_TRAITS).filter((k) => k.startsWith("thumb_"));

export const thumbnailDir = () => join(mediaHome(), "analytics", "thumbnails");

/** YouTube's 480×360 still for a video id: enough to tell what the thumbnail shows. */
export const thumbnailUrl = (youtubeId: string) => `https://i.ytimg.com/vi/${encodeURIComponent(youtubeId)}/hqdefault.jpg`;

export interface PastThumbnail { youtubeId: string; title: string; short: boolean; views: number; path: string | null; problem?: string }

/** Public channel videos whose thumbnails haven't been described yet, most viewed first. */
export const undescribed = (db: StudioDb) => {
  const totals = videoTotals(db);
  return channelVideoRows(db)
    .filter((v) => {
      const declared = { ...videoDeclaredTraits(db, v.youtubeId), ...(v.project ? readProjectTraits(v.project) : {}) };
      return v.privacy === "public" && !THUMB_TRAITS.some((t) => declared[t]);
    })
    .map((v) => ({ v, views: totals.get(v.youtubeId)?.views ?? v.viewCount ?? 0 }))
    .sort((a, b) => b.views - a.views);
};

export const fetchPastThumbnails = async (db: StudioDb, deps: { fetchFn: FetchFn; dir?: string; ids?: string[]; limit?: number }):
  Promise<{ thumbnails: PastThumbnail[]; remaining: number }> => {
  const dir = deps.dir ?? thumbnailDir();
  mkdirSync(dir, { recursive: true });
  const all = undescribed(db);
  const wanted = deps.ids?.length ? all.filter((x) => deps.ids!.includes(x.v.youtubeId)) : all;
  const batch = wanted.slice(0, Math.min(deps.limit ?? THUMB_BATCH, THUMB_BATCH));
  const thumbnails = await Promise.all(batch.map(async ({ v, views }): Promise<PastThumbnail> => {
    const path = join(dir, `${v.youtubeId}.jpg`);
    const base = { youtubeId: v.youtubeId, title: v.title, short: isShort(v), views };
    if (existsSync(path) && statSync(path).size > 0) return { ...base, path };
    try {
      const res = await deps.fetchFn(thumbnailUrl(v.youtubeId));
      if (!res.ok) return { ...base, path: null, problem: `YouTube answered ${res.status}` };
      writeFileSync(path, Buffer.from(await res.arrayBuffer()));
      return { ...base, path };
    } catch (e) {
      return { ...base, path: null, problem: e instanceof Error ? e.message : String(e) };
    }
  }));
  return { thumbnails, remaining: Math.max(0, wanted.length - batch.length) };
};
