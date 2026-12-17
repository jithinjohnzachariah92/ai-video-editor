/**
 * Agent turns in the studio database: started, finished, or cut off. The record outlives the
 * process, so after a restart or logout the studio knows a turn never finished and can offer Resume.
 */
import { and, desc, eq, isNotNull, lt } from "drizzle-orm";

import type { Conversation } from "@/server/agent/conversations";
import { ensureConversationOwner } from "@/server/agent/sessionStore";
import type { StudioDb } from "@/server/db/client";
import { agentTurns, projects } from "@/server/db/schema";
import { emptyObservation, parseSessionTotals, turnUsage, type TurnUsageObservation } from "@/server/agent/turnUsage";

export type TurnStatus = "running" | "done" | "failed" | "stopped" | "interrupted";

export interface TurnRecord {
  id: number;
  status: TurnStatus;
  prompt: string;
  source: "user" | "studio";
  startedAt: string;
  endedAt: string | null;
  error: string | null;
}

const isoNow = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");

export const startTurn = (db: StudioDb, c: Conversation, prompt: string, source: "user" | "studio"): number =>
  db.insert(agentTurns).values({ projectId: ensureConversationOwner(db, c.owner), scope: c.scope, prompt, source })
    .returning({ id: agentTurns.id }).get().id;

export const setTurnSession = (db: StudioDb, turnId: number, sessionId: string): void => {
  db.update(agentTurns).set({ sdkSessionId: sessionId }).where(eq(agentTurns.id, turnId)).run();
};

/** The session's running totals after the latest earlier turn of the same SDK session, if recorded. */
const previousSessionTotals = (db: StudioDb, turnId: number, sessionId: string | null) => {
  if (!sessionId) return null;
  const row = db.select({ totals: agentTurns.sessionTotals }).from(agentTurns)
    .where(and(eq(agentTurns.sdkSessionId, sessionId), lt(agentTurns.id, turnId), isNotNull(agentTurns.sessionTotals)))
    .orderBy(desc(agentTurns.id)).get();
  return parseSessionTotals(row?.totals);
};

/**
 * Close a turn with how it ended and what it used. Usage is stored as the turn's own share: its session
 * totals minus those after the previous turn of the same session (see turnUsage.ts).
 */
export const finishTurn = (
  db: StudioDb, turnId: number, status: Exclude<TurnStatus, "running">, error?: string,
  usage: TurnUsageObservation = emptyObservation(),
): void => {
  const turn = db.select({ sessionId: agentTurns.sdkSessionId }).from(agentTurns).where(eq(agentTurns.id, turnId)).get();
  const own = usage.sessionTotals ? turnUsage(usage.sessionTotals, previousSessionTotals(db, turnId, turn?.sessionId ?? null)) : null;
  db.update(agentTurns).set({
    status, error: error ?? null, endedAt: isoNow(),
    ...(own ? {
      inputTokens: own.inputTokens, outputTokens: own.outputTokens,
      cacheReadTokens: own.cacheReadTokens, cacheWriteTokens: own.cacheWriteTokens,
      costUsd: own.costUsd, sessionTotals: usage.sessionTotals,
    } : {}),
    limitHit: usage.limitHit,
    limitResetsAt: usage.limitResetsAt,
    planWindowPercent: usage.planWindow?.percent ?? null,
    planWindow: usage.planWindow?.window ?? null,
    planWindowResetsAt: usage.planWindow?.resetsAt ?? null,
    planWindowStatus: usage.planWindow?.status ?? null,
    planWindowThreshold: usage.planWindow?.threshold ?? null,
  }).where(and(eq(agentTurns.id, turnId), eq(agentTurns.status, "running"))).run();
};

/** At studio start: every turn still "running" belonged to a process that no longer exists. */
export const markRunningTurnsInterrupted = (db: StudioDb): number =>
  db.update(agentTurns).set({ status: "interrupted", endedAt: isoNow(), error: "the studio stopped before the turn finished" })
    .where(eq(agentTurns.status, "running")).run().changes;

export const latestTurn = (db: StudioDb, c: Conversation): TurnRecord | null => {
  const row = db.select({
    id: agentTurns.id, status: agentTurns.status, prompt: agentTurns.prompt, source: agentTurns.source,
    startedAt: agentTurns.startedAt, endedAt: agentTurns.endedAt, error: agentTurns.error,
  }).from(agentTurns).innerJoin(projects, eq(agentTurns.projectId, projects.id))
    .where(and(eq(projects.name, c.owner), eq(agentTurns.scope, c.scope))).orderBy(desc(agentTurns.id)).get();
  return row ?? null;
};

/** What the studio sends to continue an interrupted turn (the session resumes with full context). */
export const resumePrompt = (turn: TurnRecord): string =>
  `Your previous turn was cut off at ${turn.endedAt ?? turn.startedAt} UTC before it finished (the studio stopped: ` +
  `a restart, logout or crash). The request was: "${turn.prompt.slice(0, 500)}". Check what was already done ` +
  "(files you wrote, renders or thumbnails in progress or finished) and continue from there. Don't redo finished work.";
