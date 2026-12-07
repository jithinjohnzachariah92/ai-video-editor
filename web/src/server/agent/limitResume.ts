/**
 * Continuing work the Claude plan's usage limit stopped, once the limit resets.
 *
 * When a turn is refused by the limit and the reset time is known (turnUsage.ts), the turn is marked
 * auto_resume = "scheduled" and the creator sees when it will continue. At the reset (plus a minute) the studio
 * resumes the same session with a prompt that says what happened, exactly like the Resume button. A new message
 * from the creator, or Stop, cancels it: their newest instruction wins. Schedules are in the database, so a
 * restart re-arms them; one older than STALE_HOURS is dropped instead of acting on stale context.
 */
import { and, eq, inArray } from "drizzle-orm";

import { conversation, type Conversation } from "@/server/agent/conversations";
import type { StudioDb } from "@/server/db/client";
import { agentTurns, projects } from "@/server/db/schema";

export const AFTER_RESET_MS = 60_000;
export const BUSY_RETRY_MS = 5 * 60_000;
export const STALE_HOURS = 12;

export interface PendingResume {
  turnId: number;
  conversation: Conversation;
  prompt: string;
  startedAt: string;
  resetsAt: string;
}

export const scheduleResume = (db: StudioDb, turnId: number): void => {
  db.update(agentTurns).set({ autoResume: "scheduled" }).where(eq(agentTurns.id, turnId)).run();
};

export const pendingResumes = (db: StudioDb): PendingResume[] =>
  db.select({ id: agentTurns.id, scope: agentTurns.scope, prompt: agentTurns.prompt, startedAt: agentTurns.startedAt,
    resetsAt: agentTurns.limitResetsAt, owner: projects.name })
    .from(agentTurns).innerJoin(projects, eq(agentTurns.projectId, projects.id))
    .where(eq(agentTurns.autoResume, "scheduled")).all()
    .filter((r) => r.resetsAt)
    .map((r) => ({ turnId: r.id, conversation: conversation(r.owner, r.scope), prompt: r.prompt, startedAt: r.startedAt, resetsAt: r.resetsAt as string }));

const setState = (db: StudioDb, ids: number[], state: "done" | "cancelled") => {
  if (ids.length) db.update(agentTurns).set({ autoResume: state }).where(inArray(agentTurns.id, ids)).run();
};

/** Cancels a conversation's scheduled continuation (a new message or Stop). Returns how many were cancelled. */
export const cancelResumes = (db: StudioDb, c: Conversation): number => {
  const ids = pendingResumes(db).filter((p) => p.conversation.owner === c.owner && p.conversation.scope === c.scope).map((p) => p.turnId);
  setState(db, ids, "cancelled");
  return ids.length;
};

export const limitResumePrompt = (p: Pick<PendingResume, "prompt" | "startedAt">): string =>
  `Your previous turn (started ${p.startedAt} UTC) stopped because the creator's Claude plan reached its usage limit; ` +
  `the limit has reset now. The request was: "${p.prompt.slice(0, 500)}". Check what was already done (files you wrote, ` +
  "renders or thumbnails in progress or finished) and continue from there. Don't redo finished work, and keep your " +
  "turns lean: the limit applies again.";

export const resetClock = (iso: string): string => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

export interface ResumerDeps {
  getDb: () => StudioDb;
  isBusy: (c: Conversation) => boolean;
  send: (c: Conversation, text: string) => Promise<void>;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export const createLimitResumer = (deps: ResumerDeps) => {
  const now = deps.now ?? Date.now;
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, Math.min(ms, 2 ** 31 - 1)));
  const clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const timers = new Map<number, unknown>();

  const fire = async (turnId: number) => {
    timers.delete(turnId);
    const db = deps.getDb();
    const pending = pendingResumes(db).find((p) => p.turnId === turnId);
    if (!pending) return; // cancelled meanwhile
    if (deps.isBusy(pending.conversation)) {
      timers.set(turnId, setTimer(() => void fire(turnId), BUSY_RETRY_MS));
      return;
    }
    db.update(agentTurns).set({ autoResume: "done" }).where(and(eq(agentTurns.id, turnId), eq(agentTurns.autoResume, "scheduled"))).run();
    await deps.send(pending.conversation, limitResumePrompt(pending));
  };

  /** (Re)arms a timer for every scheduled continuation; drops stale ones. */
  const arm = (): void => {
    const db = deps.getDb();
    const stale: number[] = [];
    for (const p of pendingResumes(db)) {
      if (timers.has(p.turnId)) continue;
      const due = Date.parse(p.resetsAt) + AFTER_RESET_MS;
      if (now() - due > STALE_HOURS * 3600_000) {
        stale.push(p.turnId);
        continue;
      }
      timers.set(p.turnId, setTimer(() => void fire(p.turnId), Math.max(0, due - now())));
    }
    setState(db, stale, "cancelled");
  };

  const cancel = (c: Conversation): number => {
    const db = deps.getDb();
    for (const p of pendingResumes(db)) {
      if (p.conversation.owner === c.owner && p.conversation.scope === c.scope && timers.has(p.turnId)) {
        clearTimer(timers.get(p.turnId));
        timers.delete(p.turnId);
      }
    }
    return cancelResumes(db, c);
  };

  return { arm, cancel, armedCount: () => timers.size };
};

export type LimitResumer = ReturnType<typeof createLimitResumer>;
