/**
 * The few YouTube Data API calls the studio makes, with the resumable upload protocol:
 * start a session (metadata) -> send the file in chunks -> if anything breaks, ask the session how far
 * it got and continue from there. Endpoints are injectable so tests run against a fake server.
 */
import type { FetchFn } from "@/server/youtube/googleAuth";

export interface Endpoints {
  api: string;
  upload: string;
}

export const GOOGLE: Endpoints = {
  api: "https://www.googleapis.com/youtube/v3",
  upload: "https://www.googleapis.com/upload/youtube/v3",
};

/** Chunks must be multiples of 256 KiB; 16 MiB keeps progress smooth and retries cheap. */
export const CHUNK_BYTES = 64 * 256 * 1024;

export class YouTubeError extends Error {
  constructor(readonly status: number, readonly reason: string | null, message: string) {
    super(message);
  }

  /** Worth retrying: the server or the connection, not the request. */
  get transient(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

export class SessionExpired extends Error {
  constructor() {
    super("The upload session expired (they last about a week); starting a fresh upload.");
  }
}

const explain = (reason: string | null, status: number, message: string): string => {
  if (reason === "uploadLimitExceeded") {
    return "YouTube's daily upload limit for this Google project is used up; it resets at midnight Pacific time.";
  }
  if (reason === "quotaExceeded" || reason === "rateLimitExceeded" || reason === "RATE_LIMIT_EXCEEDED") {
    return "YouTube's daily API allowance for this Google project is used up; it resets at midnight Pacific time.";
  }
  if (reason === "youtubeSignupRequired") return "This Google account has no YouTube channel yet.";
  if (reason === "accessNotConfigured" || reason === "SERVICE_DISABLED") {
    return `${message.match(/YouTube [A-Za-z ]+API/)?.[0] ?? "This Google API"} isn't enabled for your Google Cloud project: ` +
      "enable it under APIs & Services → Library (YouTube Analytics API and YouTube Reporting API), then sync again.";
  }
  if (reason === "insufficientPermissions" || reason === "ACCESS_TOKEN_SCOPE_INSUFFICIENT") {
    return "The studio doesn't have permission for this yet: click Reconnect on the YouTube account page and allow analytics.";
  }
  if (status === 401) return "YouTube refused the sign-in; reconnect YouTube in the studio.";
  return message || `YouTube answered ${status}`;
};

export const toError = async (response: Response): Promise<YouTubeError> => {
  let reason: string | null = null;
  let message = "";
  try {
    const data = (await response.json()) as { error?: { message?: string; errors?: { reason?: string }[] } };
    reason = data.error?.errors?.[0]?.reason ?? null;
    message = data.error?.message ?? "";
  } catch {
    // not JSON
  }
  return new YouTubeError(response.status, reason, explain(reason, response.status, message));
};

/** A failed request (no answer at all) as a transient YouTubeError. */
export const guarded = async (call: () => Promise<Response>): Promise<Response> => {
  try {
    return await call();
  } catch (error) {
    throw new YouTubeError(0, "network", `Connection problem: ${(error as Error).message}`);
  }
};

export interface Channel {
  id: string;
  title: string;
  /** The channel's avatar (YouTube's image URL), if it has one. */
  thumbnail: string | null;
}

export const myChannel = async (token: string, fetchFn: FetchFn, ep: Endpoints = GOOGLE): Promise<Channel | null> => {
  const response = await guarded(() => fetchFn(`${ep.api}/channels?part=snippet&mine=true`, { headers: { Authorization: `Bearer ${token}` } }));
  if (!response.ok) throw await toError(response);
  const data = (await response.json()) as {
    items?: { id: string; snippet?: { title?: string; thumbnails?: Record<string, { url?: string }> } }[];
  };
  const item = data.items?.[0];
  const thumbs = item?.snippet?.thumbnails ?? {};
  return item ? { id: item.id, title: item.snippet?.title ?? item.id, thumbnail: thumbs.default?.url ?? thumbs.medium?.url ?? null } : null;
};

/** Start a resumable upload with the video's metadata; returns the session URI. */
export const startUploadSession = async (token: string, metadata: { snippet: object; status: object }, totalBytes: number,
  fetchFn: FetchFn, ep: Endpoints = GOOGLE): Promise<string> => {
  const response = await guarded(() => fetchFn(`${ep.upload}/videos?uploadType=resumable&part=snippet,status`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Length": String(totalBytes), "X-Upload-Content-Type": "video/mp4",
    },
    body: JSON.stringify(metadata),
  }));
  if (!response.ok) throw await toError(response);
  const location = response.headers.get("location");
  if (!location) throw new YouTubeError(response.status, null, "YouTube didn't return an upload session");
  return location;
};

export type UploadProgress = { done: false; offset: number } | { done: true; videoId: string };

const progressFrom = async (response: Response): Promise<UploadProgress> => {
  if (response.status === 200 || response.status === 201) {
    const data = (await response.json()) as { id?: string };
    if (!data.id) throw new YouTubeError(response.status, null, "YouTube finished the upload but returned no video id");
    return { done: true, videoId: data.id };
  }
  if (response.status === 308) {
    const range = response.headers.get("range"); // "bytes=0-12345": bytes received so far
    const end = range ? Number(range.split("-")[1]) : -1;
    return { done: false, offset: end + 1 };
  }
  if (response.status === 404 || response.status === 410) throw new SessionExpired();
  throw await toError(response);
};

/** Ask an upload session how many bytes it already has (after any interruption). */
export const queryUpload = async (token: string, sessionUri: string, totalBytes: number, fetchFn: FetchFn): Promise<UploadProgress> =>
  progressFrom(await guarded(() => fetchFn(sessionUri, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, "Content-Length": "0", "Content-Range": `bytes */${totalBytes}` },
  })));

/** Send one chunk starting at `offset`. */
export const sendChunk = async (token: string, sessionUri: string, chunk: Uint8Array<ArrayBuffer>, offset: number, totalBytes: number,
  fetchFn: FetchFn): Promise<UploadProgress> =>
  progressFrom(await guarded(() => fetchFn(sessionUri, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token}`, "Content-Length": String(chunk.byteLength),
      "Content-Range": `bytes ${offset}-${offset + chunk.byteLength - 1}/${totalBytes}`,
    },
    body: chunk,
  })));

/** Set the video's custom thumbnail (JPEG/PNG under 2 MB; the channel must be verified). */
export const setThumbnail = async (token: string, videoId: string, image: Uint8Array<ArrayBuffer>, mime: string, fetchFn: FetchFn,
  ep: Endpoints = GOOGLE): Promise<void> => {
  const response = await guarded(() => fetchFn(`${ep.upload}/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": mime, "Content-Length": String(image.byteLength) },
    body: image,
  }));
  if (response.status === 403) {
    throw new YouTubeError(403, "forbidden", "YouTube didn't accept a custom thumbnail: verify the channel by phone at youtube.com/verify (it can take a day), then set it again.");
  }
  if (!response.ok) throw await toError(response);
};

/** What YouTube says about a video after the bytes arrived (owner-only parts; costs 1 quota unit). */
export interface VideoProcessingItem {
  status?: { uploadStatus?: string; failureReason?: string; rejectionReason?: string };
  processingDetails?: {
    processingStatus?: string;
    processingFailureReason?: string;
    processingProgress?: { partsTotal?: string | number; partsProcessed?: string | number; timeLeftMs?: string | number };
  };
}

/** The video's status and processing details, or null when YouTube has no such video (deleted). */
export const videoProcessing = async (token: string, videoId: string, fetchFn: FetchFn, ep: Endpoints = GOOGLE):
  Promise<VideoProcessingItem | null> => {
  const url = `${ep.api}/videos?part=status,processingDetails&id=${encodeURIComponent(videoId)}`;
  const response = await guarded(() => fetchFn(url, { headers: { Authorization: `Bearer ${token}` } }));
  if (!response.ok) throw await toError(response);
  const data = (await response.json()) as { items?: VideoProcessingItem[] };
  return data.items?.[0] ?? null;
};
