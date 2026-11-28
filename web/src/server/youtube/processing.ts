/**
 * Keeping the studio in step with YouTube after an upload: YouTube receives the bytes, then processes
 * the video (SD, HD, 4K, checks) before it's playable. The studio asks YouTube (videos.list: status +
 * processingDetails, 1 quota unit) until it settles, so the studio says "Processing on YouTube" while
 * YouTube Studio does, and "Ready" or YouTube's reason when it's over.
 */
import type { ProcessingState } from "@/lib/uploadView";
import type { VideoProcessingItem } from "@/server/youtube/youtubeApi";

export type { ProcessingState };

export interface ProcessingView {
  state: ProcessingState;
  percent: number | null;
  timeLeftMs: number | null;
  reason: string | null;
}

const num = (value: string | number | undefined): number | null => {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

/** Plain words for YouTube's reason codes. */
const REASONS: Record<string, string> = {
  codec: "YouTube couldn't read the video's codec",
  conversion: "YouTube couldn't convert the video",
  emptyFile: "the file YouTube received was empty",
  invalidFile: "YouTube couldn't read the file",
  tooSmall: "the file was too small",
  uploadAborted: "the upload was cut off",
  copyright: "rejected for copyright",
  duplicate: "rejected as a duplicate of a video already on the channel",
  inappropriate: "rejected as inappropriate",
  length: "rejected for being too long (verify the channel to upload over 15 minutes)",
  termsOfUse: "rejected under YouTube's terms of use",
  trademark: "rejected for trademark",
  uploaderAccountClosed: "the channel was closed",
  uploaderAccountSuspended: "the channel is suspended",
  claim: "rejected after a copyright claim",
  legal: "rejected for legal reasons",
  streamingFailed: "processing failed",
  transcodeFailed: "YouTube couldn't convert the video",
  uploadFailed: "the upload failed on YouTube's side",
  other: "YouTube didn't say why",
};

const explain = (code: string | undefined): string => (code ? REASONS[code] ?? code : "YouTube didn't say why");

/** YouTube's answer, as the studio's processing state. `null` item = YouTube has no such video. */
export const processingFrom = (item: VideoProcessingItem | null): ProcessingView => {
  if (!item) return { state: "gone", percent: null, timeLeftMs: null, reason: "the video is no longer on YouTube" };
  const upload = item.status?.uploadStatus;
  const details = item.processingDetails;
  if (upload === "rejected") return { state: "rejected", percent: null, timeLeftMs: null, reason: explain(item.status?.rejectionReason) };
  if (upload === "failed") return { state: "failed", percent: null, timeLeftMs: null, reason: explain(item.status?.failureReason) };
  if (upload === "deleted") return { state: "gone", percent: null, timeLeftMs: null, reason: "the video was deleted" };
  if (details?.processingStatus === "failed" || details?.processingStatus === "terminated") {
    return { state: "failed", percent: null, timeLeftMs: null, reason: explain(details.processingFailureReason) };
  }
  if (upload === "processed" || details?.processingStatus === "succeeded") {
    return { state: "ready", percent: 100, timeLeftMs: null, reason: null };
  }
  const total = num(details?.processingProgress?.partsTotal);
  const done = num(details?.processingProgress?.partsProcessed);
  return {
    state: "processing",
    percent: total && done !== null ? Math.min(99, Math.floor((done / total) * 100)) : null,
    timeLeftMs: num(details?.processingProgress?.timeLeftMs),
    reason: null,
  };
};

export const SETTLED: ReadonlySet<ProcessingState> = new Set(["ready", "failed", "rejected", "gone"]);

/**
 * How long to wait before asking again: often while YouTube is likely busy, then rarely. Returns null to
 * stop following (after a day the creator is told to look in YouTube Studio). About 60 checks per video.
 */
export const nextCheckMs = (sinceUploadMs: number): number | null => {
  if (sinceUploadMs < 15 * 60_000) return 30_000;
  if (sinceUploadMs < 2 * 3600_000) return 3 * 60_000;
  if (sinceUploadMs < 24 * 3600_000) return 30 * 60_000;
  return null;
};
