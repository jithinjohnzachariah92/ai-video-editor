/**
 * Plan usage per video, from the recorded agent turns: the measure every cost improvement is judged by.
 * A long video's figures include its shorts, since they are made from the same footage and plan.
 */
import { and, desc, eq, gt, inArray, isNotNull } from "drizzle-orm";

import type { StudioDb } from "@/server/db/client";
import { agentTurns, projects } from "@/server/db/schema";
import type { PlanWindowReading } from "@/server/agent/turnUsage";

export interface VideoUsage {
  /** Agent turns in the project chat and the YouTube chat, all projects included. */
  turns: number;
  /** Turns with token figures (turns before usage was measured have none). */
  measuredTurns: number;
  /** Time the agent spent working, from turns that ended on their own (an interrupted turn's end is the restart). */
  agentMinutes: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /** The SDK's API-list-price estimate: compares videos, it is not what the plan costs. */
  costUsd: number;
  /** Turns stopped by the plan's usage limit. */
  limitHits: number;
}

const minutesBetween = (start: string, end: string | null): number => {
  if (!end) return 0;
  const ms = Date.parse(end) - Date.parse(start);
  return Number.isFinite(ms) && ms > 0 ? ms / 60_000 : 0;
};

export const videoUsage = (db: StudioDb, names: string[]): VideoUsage => {
  const empty: VideoUsage = {
    turns: 0, measuredTurns: 0, agentMinutes: 0, inputTokens: 0, outputTokens: 0,
    cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0, limitHits: 0,
  };
  if (names.length === 0) return empty;
  const rows = db.select({
    status: agentTurns.status, startedAt: agentTurns.startedAt, endedAt: agentTurns.endedAt,
    inputTokens: agentTurns.inputTokens, outputTokens: agentTurns.outputTokens,
    cacheReadTokens: agentTurns.cacheReadTokens, cacheWriteTokens: agentTurns.cacheWriteTokens,
    costUsd: agentTurns.costUsd, limitHit: agentTurns.limitHit,
  }).from(agentTurns).innerJoin(projects, eq(agentTurns.projectId, projects.id))
    .where(inArray(projects.name, names)).all();
  return rows.reduce<VideoUsage>((u, r) => ({
    turns: u.turns + 1,
    measuredTurns: u.measuredTurns + (r.costUsd === null ? 0 : 1),
    agentMinutes: u.agentMinutes + (r.status === "interrupted" || r.status === "running" ? 0 : minutesBetween(r.startedAt, r.endedAt)),
    inputTokens: u.inputTokens + (r.inputTokens ?? 0),
    outputTokens: u.outputTokens + (r.outputTokens ?? 0),
    cacheReadTokens: u.cacheReadTokens + (r.cacheReadTokens ?? 0),
    cacheWriteTokens: u.cacheWriteTokens + (r.cacheWriteTokens ?? 0),
    costUsd: u.costUsd + (r.costUsd ?? 0),
    limitHits: u.limitHits + (r.limitHit ? 1 : 0),
  }), empty);
};

/** The latest plan-window reading whose window hasn't reset yet, from any chat. */
export const currentPlanWindow = (db: StudioDb, now: Date = new Date()): PlanWindowReading | null => {
  const row = db.select({
    window: agentTurns.planWindow, percent: agentTurns.planWindowPercent, resetsAt: agentTurns.planWindowResetsAt,
    limitHit: agentTurns.limitHit, status: agentTurns.planWindowStatus, threshold: agentTurns.planWindowThreshold,
  }).from(agentTurns)
    .where(and(isNotNull(agentTurns.planWindowResetsAt), gt(agentTurns.planWindowResetsAt, now.toISOString())))
    .orderBy(desc(agentTurns.id)).get();
  if (!row?.window || !row.resetsAt) return null;
  // rows before 17 Dec 2026 have no stored status: the limit flag is all they say
  const status = row.status ?? (row.limitHit ? "rejected" : "allowed");
  return { window: row.window, percent: row.percent, threshold: row.threshold, resetsAt: row.resetsAt, status };
};
