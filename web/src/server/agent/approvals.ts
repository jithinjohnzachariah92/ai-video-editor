/**
 * Pending permission requests: when the agent wants to run a tool that isn't pre-approved, the SDK
 * calls canUseTool; we park the request here, show it in the UI, and resolve it when the creator
 * clicks Allow or Deny. A request is also cancelled if the turn is aborted.
 */
import { randomUUID } from "node:crypto";

import { conversationKey, SCOPES, type Scope } from "@/server/agent/conversations";

/** `ended`: nobody answered; the turn was stopped or the run ended first (not the creator saying no). */
export type Decision = { behavior: "allow" } | { behavior: "deny"; message: string; ended?: true };

interface Pending {
  id: string;
  project: string;
  /** When the request was made (ISO): how long the creator has been asked. */
  since: string;
  resolve: (decision: Decision) => void;
}

const store = globalThis as typeof globalThis & { __studioApprovals?: Map<string, Pending> };
const pending = (store.__studioApprovals ??= new Map<string, Pending>());

/** Register a request; returns its id and a promise that settles with the creator's decision. */
export const requestApproval = (project: string, signal?: AbortSignal): { id: string; decision: Promise<Decision> } => {
  const id = randomUUID();
  const decision = new Promise<Decision>((resolve) => {
    pending.set(id, { id, project, since: new Date().toISOString(), resolve });
    signal?.addEventListener("abort", () => {
      if (pending.delete(id)) resolve({ behavior: "deny", message: "The turn was stopped.", ended: true });
    }, { once: true });
  });
  return { id, decision };
};

/** Resolve a request. Returns false if it doesn't exist (already answered or for another project). */
export const resolveApproval = (project: string, id: string, decision: Decision): boolean => {
  const entry = pending.get(id);
  if (!entry || entry.project !== project) return false;
  pending.delete(id);
  entry.resolve(decision);
  return true;
};

/**
 * Decline every request still open for a conversation. Called when an SDK query ends (finished, failed or
 * dropped before a retry): nothing can act on its requests any more, so each settles as declined, its
 * permission prompt records `approval_resolved`, and the studio never shows a dead request as live.
 */
export const cancelApprovals = (project: string, message: string): number => {
  let cancelled = 0;
  for (const entry of [...pending.values()]) {
    if (entry.project !== project) continue;
    pending.delete(entry.id);
    entry.resolve({ behavior: "deny", message, ended: true });
    cancelled += 1;
  }
  return cancelled;
};

export const pendingFor = (project: string): string[] =>
  [...pending.values()].filter((p) => p.project === project).map((p) => p.id);

/** When the oldest request still waiting in any of a project's conversations was made, or null. */
export const waitingSince = (owner: string): string | null => {
  const keys = new Set(SCOPES.map((scope) => conversationKey({ owner, scope })));
  const times = [...pending.values()].filter((p) => keys.has(p.project)).map((p) => p.since).sort();
  return times[0] ?? null;
};

/** Which of a project's conversations wait for the creator's answer now (banners, the projects page). */
export const waitingScopes = (owner: string): Scope[] =>
  SCOPES.filter((scope) => pendingFor(conversationKey({ owner, scope })).length > 0);
