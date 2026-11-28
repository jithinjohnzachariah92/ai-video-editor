/**
 * An upload as the pages show it, and the one place that says which phase it is in: sending the
 * bytes, stopped, then YouTube's own processing (followed by server/youtube/processing.ts) until it's
 * ready or YouTube gives a reason. Pure and shared by the server and the browser.
 */
export type ProcessingState = "pending" | "processing" | "ready" | "failed" | "rejected" | "gone";

export interface UploadView {
  id: number;
  runId: string;
  status: "uploading" | "done" | "failed" | "cancelled";
  bytesSent: number;
  totalBytes: number;
  youtubeId: string | null;
  error: string | null;
  thumbnailStatus: string;
  thumbnailError: string | null;
  processing: ProcessingState | null;
  processingPercent: number | null;
  processingTimeLeftMs: number | null;
  processingReason: string | null;
}

/** unchecked = the bytes are on YouTube, but the studio couldn't find out how processing went (sign-in, a day passed). */
export type UploadPhase = "sending" | "stopped" | "cancelled" | "processing" | "unchecked" | "ready" | "problem";

export const uploadPhase = (u: Pick<UploadView, "status" | "processing"> & Partial<Pick<UploadView, "processingReason">>): UploadPhase => {
  if (u.status === "uploading") return "sending";
  if (u.status === "failed") return "stopped";
  if (u.status === "cancelled") return "cancelled";
  if (u.processing === "ready") return "ready";
  if (u.processing === "failed" || u.processing === "rejected" || u.processing === "gone") return "problem";
  if (u.processingReason) return "unchecked"; // still unsettled, and the studio stopped asking: say why
  return "processing"; // done sending; YouTube is (or will be) processing
};

export const sendPercent = (u: Pick<UploadView, "bytesSent" | "totalBytes">): number =>
  u.totalBytes ? Math.floor((u.bytesSent / u.totalBytes) * 100) : 0;

/** "about 3 min left" from YouTube's estimate, or "" when it gave none. */
export const timeLeft = (ms: number | null): string => {
  if (ms === null || ms <= 0) return "";
  const minutes = Math.ceil(ms / 60_000);
  return minutes < 60 ? `about ${minutes} min left` : `about ${Math.round(minutes / 60)} h left`;
};

export const studioUrl = (youtubeId: string): string => `https://studio.youtube.com/video/${youtubeId}/edit`;
