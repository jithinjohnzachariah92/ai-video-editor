/**
 * Pending permission requests: when the agent wants to run a tool that isn't pre-approved, the SDK
 * calls canUseTool; we park the request here, show it in the UI, and resolve it when the creator
 * clicks Allow or Deny. A request is also cancelled if the turn is aborted.
 */
import { randomUUID } from "node:crypto";

import { conversationKey, SCOPES, type Scope } from "@/server/agent/conversations";

export type Decision = { behavior: "allow" } | { behavior: "deny"; message: string };

interface Pending {
  id: string;
  project: string;
  resolve: (decision: Decision) => void;
}

const store = globalThis as typeof globalThis & { __studioApprovals?: Map<string, Pending> };
const pending = (store.__studioApprovals ??= new Map<string, Pending>());

/** Register a request; returns its id and a promise that settles with the creator's decision. */
export const requestApproval = (project: string, signal?: AbortSignal): { id: string; decision: Promise<Decision> } => {
  const id = randomUUID();
  const decision = new Promise<Decision>((resolve) => {
    pending.set(id, { id, project, resolve });
    signal?.addEventListener("abort", () => {
      if (pending.delete(id)) resolve({ behavior: "deny", message: "The turn was stopped." });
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

export const pendingFor = (project: string): string[] =>
  [...pending.values()].filter((p) => p.project === project).map((p) => p.id);

/** Which of a project's conversations wait for the creator's answer now (banners, the projects page). */
export const waitingScopes = (owner: string): Scope[] =>
  SCOPES.filter((scope) => pendingFor(conversationKey({ owner, scope })).length > 0);
