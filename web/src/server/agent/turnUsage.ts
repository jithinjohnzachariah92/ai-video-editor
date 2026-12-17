/**
 * How much of the Claude plan an agent turn used, from what the Agent SDK reports.
 *
 * Two facts shape this module:
 * - The SDK's per-model usage (`modelUsage` on the result message) is the session's running total, and the
 *   studio resumes the same session for every turn of a chat. A turn's own usage is therefore the difference
 *   between its session totals and the previous turn's (`turnUsage`); summing raw results would count every
 *   earlier turn again.
 * - Plan limits arrive two ways: a `rate_limit_event` (utilization as a fraction, reset time in epoch seconds,
 *   as the CLI itself reads them) and, when a turn is refused, an error text such as
 *   "You've hit your 5-hour limit · resets 7:20pm (Europe/London)".
 *
 * Everything here is pure, so it is tested without the SDK.
 */
import type { ModelUsage, SDKRateLimitInfo } from "@anthropic-ai/claude-agent-sdk";

export interface SessionTotals {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /** The SDK's estimate at API list prices: a proxy for plan usage, not a bill. */
  costUsd: number;
}

export interface PlanWindowReading {
  /** five_hour, seven_day, ... as the SDK names the window. */
  window: string;
  status: "allowed" | "allowed_warning" | "rejected";
  /** 0-100, or null when the SDK didn't say (in practice it rarely does: status and threshold are what arrive). */
  percent: number | null;
  /** 0-100: the warning threshold the window has passed (with status allowed_warning), or null. */
  threshold: number | null;
  resetsAt: string | null;
}

/** Everything the runner learned about a turn's usage while it ran. */
export interface TurnUsageObservation {
  /** The session's running totals from the turn's last result message, if any arrived. */
  sessionTotals: SessionTotals | null;
  /** The latest plan-window reading during the turn. */
  planWindow: PlanWindowReading | null;
  /** The turn was refused by a plan limit (rejected rate-limit event, or the limit error text). */
  limitHit: boolean;
  limitResetsAt: string | null;
}

export const emptyObservation = (): TurnUsageObservation =>
  ({ sessionTotals: null, planWindow: null, limitHit: false, limitResetsAt: null });

/** Sums the SDK's per-model running totals into one set (Opus, Haiku helpers and subagents together). */
export const sessionTotalsOf = (modelUsage: Record<string, ModelUsage> | undefined | null): SessionTotals | null => {
  const models = Object.values(modelUsage ?? {});
  if (models.length === 0) return null;
  return models.reduce<SessionTotals>((sum, m) => ({
    inputTokens: sum.inputTokens + (m.inputTokens ?? 0),
    outputTokens: sum.outputTokens + (m.outputTokens ?? 0),
    cacheReadTokens: sum.cacheReadTokens + (m.cacheReadInputTokens ?? 0),
    cacheWriteTokens: sum.cacheWriteTokens + (m.cacheCreationInputTokens ?? 0),
    costUsd: sum.costUsd + (m.costUSD ?? 0),
  }), { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0 });
};

const FIELDS = ["inputTokens", "outputTokens", "cacheReadTokens", "cacheWriteTokens", "costUsd"] as const;

/**
 * A turn's own usage: its session totals minus those after the previous turn of the same session.
 * If any total went down, the SDK restarted its count (a /clear, or totals the transcript didn't keep),
 * so the turn's totals are its own usage.
 */
export const turnUsage = (after: SessionTotals, before: SessionTotals | null): SessionTotals => {
  if (!before || FIELDS.some((f) => after[f] < before[f])) return after;
  return {
    inputTokens: after.inputTokens - before.inputTokens,
    outputTokens: after.outputTokens - before.outputTokens,
    cacheReadTokens: after.cacheReadTokens - before.cacheReadTokens,
    cacheWriteTokens: after.cacheWriteTokens - before.cacheWriteTokens,
    costUsd: Math.max(0, after.costUsd - before.costUsd),
  };
};

/** Reads stored JSON back into SessionTotals; anything malformed counts as unknown. */
export const parseSessionTotals = (value: unknown): SessionTotals | null => {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  return FIELDS.every((f) => typeof v[f] === "number") ? (v as unknown as SessionTotals) : null;
};

const epochToIso = (seconds: number | undefined): string | null =>
  typeof seconds === "number" && Number.isFinite(seconds) ? new Date(seconds * 1000).toISOString() : null;

/** The SDK reports utilization as a fraction of the window (the CLI multiplies by 100 to show it). */
const toPercent = (utilization: number | undefined): number | null =>
  typeof utilization === "number" && Number.isFinite(utilization)
    ? Math.round(Math.min(Math.max(utilization, 0), 1) * 1000) / 10
    : null;

export const planWindowFrom = (info: SDKRateLimitInfo): PlanWindowReading => ({
  window: info.rateLimitType ?? "five_hour",
  status: info.status,
  percent: toPercent(info.utilization),
  threshold: toPercent(info.surpassedThreshold),
  resetsAt: epochToIso(info.resetsAt),
});

const LIMIT_TEXT = /hit your ([\w -]+?) limit/i;
const RESET_TEXT = /resets (?:at )?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*\(([A-Za-z_]+\/[A-Za-z_/]+|UTC)\)/i;

/** The UTC offset of a time zone at an instant, in minutes. */
const zoneOffsetMinutes = (instant: number, timeZone: string): number => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(instant)).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
  return Math.round((asUtc - Math.floor(instant / 60_000) * 60_000) / 60_000);
};

/** The next instant after `after` at which the wall clock in `timeZone` shows hour:minute. */
const nextWallTime = (hour: number, minute: number, timeZone: string, after: Date): Date => {
  const local = new Date(after.getTime() + zoneOffsetMinutes(after.getTime(), timeZone) * 60_000);
  for (let dayShift = 0; dayShift <= 2; dayShift += 1) {
    const wallAsUtc = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + dayShift, hour, minute);
    const instant = wallAsUtc - zoneOffsetMinutes(wallAsUtc, timeZone) * 60_000;
    if (instant > after.getTime()) return new Date(instant);
  }
  return new Date(after.getTime() + 24 * 3600_000);
};

/**
 * Recognises the SDK's plan-limit error ("You've hit your 5-hour limit · resets 7:20pm (Europe/London)")
 * and when the limit lifts. Returns null for any other error.
 */
export const parseLimitError = (message: string, at: Date = new Date()): { window: string; resetsAt: string | null } | null => {
  const limit = LIMIT_TEXT.exec(message);
  if (!limit) return null;
  const reset = RESET_TEXT.exec(message);
  if (!reset) return { window: limit[1].trim(), resetsAt: null };
  let hour = Number(reset[1]) % (reset[3] ? 12 : 24);
  if (reset[3]?.toLowerCase() === "pm") hour += 12;
  const minute = Number(reset[2] ?? 0);
  try {
    return { window: limit[1].trim(), resetsAt: nextWallTime(hour, minute, reset[4], at).toISOString() };
  } catch {
    return { window: limit[1].trim(), resetsAt: null }; // an unknown time zone name
  }
};
