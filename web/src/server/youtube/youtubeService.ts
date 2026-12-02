/**
 * The studio's YouTube services, process-wide (on globalThis like the other singletons): the uploader,
 * the cached channel identity, and the daily upload count (YouTube resets quotas at midnight Pacific).
 */
import { now } from "@/server/agent/agentEvents";
import { conversation, projectChannel } from "@/server/agent/conversations";
import { publish } from "@/server/agent/eventBus";
import { postNotice } from "@/server/agent/notices";
import { getDb } from "@/server/db/client";
import { accessToken, analyticsAllowed, isConnected, loadClient } from "@/server/youtube/googleAuth";
import { createUploader, type Uploader } from "@/server/youtube/uploader";
import { projectNameOf, uploadsSince } from "@/server/youtube/uploadStore";
import { myChannel, type Channel } from "@/server/youtube/youtubeApi";

export const DAILY_UPLOAD_LIMIT = 100;
const CHANNEL_TTL_MS = 10 * 60 * 1000;
/** A failed lookup (offline, signed out) is tried again after this, not on every page view. */
const CHANNEL_RETRY_MS = 60 * 1000;

const store = globalThis as typeof globalThis & {
  __studioUploader?: Uploader;
  /** The channel (or why it couldn't be read), cached either way so pages don't ask Google on every view. */
  __studioChannel?: { at: number; value: Channel | null; error: string | null };
};

export const uploader = (): Uploader =>
  (store.__studioUploader ??= createUploader({
    getDb,
    token: () => accessToken(),
    fetchFn: fetch,
    // upload news belongs to the YouTube chat
    notice: (project, notice) => postNotice(conversation(project, "youtube"), notice),
    // every page of the project re-reads the upload (progress bar, projects page button)
    changed: (project) => publish(projectChannel(project), { at: now(), kind: "upload" }),
    projectOf: (upload) => projectNameOf(getDb(), upload),
  }));

/** Start of today in Pacific time, as an ISO instant (YouTube's quota day). */
export const pacificDayStart = (now = new Date()): string => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(now).map((p) => [p.type, p.value]));
  const wallAsUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  const offset = wallAsUtc - Math.floor(now.getTime() / 1000) * 1000;            // Pacific minus UTC, in ms
  const midnightWall = Date.UTC(+parts.year, +parts.month - 1, +parts.day);
  return new Date(midnightWall - offset).toISOString().replace(/\.\d{3}Z$/, "Z");
};

export interface ConnectionStatus {
  clientConfigured: boolean;
  connected: boolean;
  channel: Channel | null;
  /** The sign-in includes read-only analytics (made after the studio started asking for it). */
  analyticsAllowed: boolean;
  uploadsToday: number;
  uploadLimit: number;
  error: string | null;
}

export const connectionStatus = async (fresh = false): Promise<ConnectionStatus> => {
  const [client, connected] = await Promise.all([loadClient().catch(() => null), isConnected().catch(() => false)]);
  let channel: Channel | null = null;
  let error: string | null = null;
  if (connected) {
    const cached = store.__studioChannel;
    if (!fresh && cached && Date.now() - cached.at < (cached.error ? CHANNEL_RETRY_MS : CHANNEL_TTL_MS)) {
      ({ value: channel, error } = cached);
    } else {
      try {
        channel = await myChannel(await accessToken(), fetch);
      } catch (e) {
        error = (e as Error).message;
      }
      store.__studioChannel = { at: Date.now(), value: channel, error };
    }
  }
  return {
    clientConfigured: Boolean(client), connected, channel, error,
    analyticsAllowed: connected && (await analyticsAllowed().catch(() => false)),
    uploadsToday: uploadsSince(getDb(), pacificDayStart()), uploadLimit: DAILY_UPLOAD_LIMIT,
  };
};

export const forgetChannel = (): void => {
  store.__studioChannel = undefined;
};
