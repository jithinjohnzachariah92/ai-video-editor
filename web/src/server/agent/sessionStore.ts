/**
 * Which Agent SDK session belongs to which conversation (so it resumes with full context), stored in
 * the studio database. Projects (and spaces such as Ideas) are registered on first use; each of a
 * project's conversations (server/agent/conversations.ts) has its own sessions.
 */
import { and, desc, eq } from "drizzle-orm";

import type { Conversation } from "@/server/agent/conversations";
import type { StudioDb } from "@/server/db/client";
import { agentSessions, projects } from "@/server/db/schema";
import { conversationKind } from "@/server/workspace/projectNames";

/** The row a conversation belongs to (a project or a space), created on first use. */
export const ensureConversationOwner = (db: StudioDb, name: string): number => {
  const existing = db.select({ id: projects.id }).from(projects).where(eq(projects.name, name)).get();
  if (existing) return existing.id;
  return db.insert(projects).values({ name, kind: conversationKind(name) }).returning({ id: projects.id }).get().id;
};

export const latestSessionId = (db: StudioDb, c: Conversation): string | undefined => {
  const row = db
    .select({ sessionId: agentSessions.sdkSessionId })
    .from(agentSessions)
    .innerJoin(projects, eq(agentSessions.projectId, projects.id))
    .where(and(eq(projects.name, c.owner), eq(agentSessions.scope, c.scope)))
    .orderBy(desc(agentSessions.id))
    .get();
  return row?.sessionId;
};

export const recordSession = (db: StudioDb, c: Conversation, sessionId: string): void => {
  const projectId = ensureConversationOwner(db, c.owner);
  const at = new Date().toISOString();
  db.insert(agentSessions)
    .values({ projectId, scope: c.scope, sdkSessionId: sessionId, lastActiveAt: at })
    .onConflictDoUpdate({ target: agentSessions.sdkSessionId, set: { lastActiveAt: at } })
    .run();
};

/** Start the next message in a fresh conversation (the old session stays in history). */
export const forgetSessions = (db: StudioDb, c: Conversation): void => {
  const row = db.select({ id: projects.id }).from(projects).where(eq(projects.name, c.owner)).get();
  if (row) db.delete(agentSessions).where(and(eq(agentSessions.projectId, row.id), eq(agentSessions.scope, c.scope))).run();
};
