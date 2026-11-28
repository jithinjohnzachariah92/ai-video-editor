/**
 * Agent turns in the studio database: started, finished, or cut off. The record outlives the
 * process, so after a restart or logout the studio knows a turn never finished and can offer Resume.
 */
import { and, desc, eq } from "drizzle-orm";

import type { Conversation } from "@/server/agent/conversations";
import { ensureConversationOwner } from "@/server/agent/sessionStore";
import type { StudioDb } from "@/server/db/client";
import { agentTurns, projects } from "@/server/db/schema";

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

export const finishTurn = (db: StudioDb, turnId: number, status: Exclude<TurnStatus, "running">, error?: string): void => {
  db.update(agentTurns).set({ status, error: error ?? null, endedAt: isoNow() })
    .where(and(eq(agentTurns.id, turnId), eq(agentTurns.status, "running"))).run();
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
