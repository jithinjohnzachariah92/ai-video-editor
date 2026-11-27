/**
 * Which Agent SDK session belongs to which project (so a project resumes with full context),
 * stored in the studio database. Projects (and spaces such as Ideas) are registered on first use.
 */
import { desc, eq } from "drizzle-orm";

import type { StudioDb } from "@/server/db/client";
import { agentSessions, projects } from "@/server/db/schema";
import { conversationKind } from "@/server/workspace/projectNames";

/** The row a conversation belongs to (a project or a space), created on first use. */
export const ensureConversationOwner = (db: StudioDb, name: string): number => {
  const existing = db.select({ id: projects.id }).from(projects).where(eq(projects.name, name)).get();
  if (existing) return existing.id;
  return db.insert(projects).values({ name, kind: conversationKind(name) }).returning({ id: projects.id }).get().id;
};

export const latestSessionId = (db: StudioDb, project: string): string | undefined => {
  const row = db
    .select({ sessionId: agentSessions.sdkSessionId })
    .from(agentSessions)
    .innerJoin(projects, eq(agentSessions.projectId, projects.id))
    .where(eq(projects.name, project))
    .orderBy(desc(agentSessions.id))
    .get();
  return row?.sessionId;
};

export const recordSession = (db: StudioDb, project: string, sessionId: string): void => {
  const projectId = ensureConversationOwner(db, project);
  const at = new Date().toISOString();
  db.insert(agentSessions)
    .values({ projectId, sdkSessionId: sessionId, lastActiveAt: at })
    .onConflictDoUpdate({ target: agentSessions.sdkSessionId, set: { lastActiveAt: at } })
    .run();
};

/** Start the next message in a fresh conversation (the old session stays in history). */
export const forgetSessions = (db: StudioDb, project: string): void => {
  const row = db.select({ id: projects.id }).from(projects).where(eq(projects.name, project)).get();
  if (row) db.delete(agentSessions).where(eq(agentSessions.projectId, row.id)).run();
};
