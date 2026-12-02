/**
 * Runs the analytics sync for the life of the studio: shortly after start, then whenever the last sync
 * is older than SYNC_EVERY_MS (checked hourly), and on demand ("Sync now"). Never two at once.
 */
import { getDb } from "@/server/db/client";
import { logger } from "@/server/logging/logger";
import { getState } from "@/server/analytics/store";
import { LAST_SYNC_KEY, runAnalyticsSync, type SyncDeps, type SyncResult } from "@/server/analytics/sync";
import { accessToken, analyticsAllowed, isConnected } from "@/server/youtube/googleAuth";

export const SYNC_EVERY_MS = 6 * 3600_000;
const CHECK_EVERY_MS = 3600_000;
const FIRST_CHECK_MS = 30_000;

export interface AnalyticsStatus {
  lastSync: SyncResult | null;
  running: boolean;
}

export interface AnalyticsServiceDeps extends SyncDeps {
  connected: () => Promise<boolean>;
}

export const createAnalyticsService = (deps: AnalyticsServiceDeps) => {
  let running: Promise<SyncResult> | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const syncNow = (): Promise<SyncResult> => {
    running ??= runAnalyticsSync(deps)
      .then((result) => {
        const summary = `${result.videos} videos, ${result.dailyRows} daily rows, ${result.reportsRead} reach reports`;
        if (result.ok) logger.info("analytics", `synced: ${summary}`);
        else logger.warn("analytics", `synced with ${result.problems.length} problem(s): ${summary}; first: ${result.problems[0]?.message}`);
        return result;
      })
      .finally(() => { running = null; });
    return running;
  };

  const due = (): boolean => {
    const last = getState<SyncResult>(deps.getDb(), LAST_SYNC_KEY);
    return !last || Date.now() - Date.parse(last.at) >= SYNC_EVERY_MS;
  };

  const check = async () => {
    try {
      if (!running && due() && (await deps.connected())) await syncNow();
    } catch (error) {
      logger.error("analytics", "scheduled sync failed", error);
    }
  };

  return {
    syncNow,
    status: (): AnalyticsStatus => ({ lastSync: getState<SyncResult>(deps.getDb(), LAST_SYNC_KEY), running: running !== null }),
    start: () => {
      if (timer) return;
      setTimeout(() => void check(), FIRST_CHECK_MS).unref?.();
      timer = setInterval(() => void check(), CHECK_EVERY_MS);
      timer.unref?.();
    },
  };
};

const store = globalThis as typeof globalThis & { __studioAnalytics?: ReturnType<typeof createAnalyticsService> };

export const analyticsService = () =>
  (store.__studioAnalytics ??= createAnalyticsService({
    getDb, fetchFn: fetch, token: () => accessToken(), analyticsAllowed, connected: () => isConnected().catch(() => false),
  }));
