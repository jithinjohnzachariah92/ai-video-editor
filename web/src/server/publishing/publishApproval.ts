/**
 * The creator's approval that a specific final render may go to YouTube (approvals table, gate
 * "publish", subject = the render's run id). Publishing (phase 4) will only ever upload an approved
 * render; a new render or an edit after approval needs approving again (see lib/projectStage.ts).
 */
import { and, desc, eq } from "drizzle-orm";

import { ensureConversationOwner } from "@/server/agent/sessionStore";
import type { StudioDb } from "@/server/db/client";
import { approvals, projects } from "@/server/db/schema";

const isoNow = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");

export const approvedRunId = (db: StudioDb, project: string): string | null => {
  const row = db.select({ subject: approvals.subjectRef, decision: approvals.decision })
    .from(approvals).innerJoin(projects, eq(approvals.projectId, projects.id))
    .where(and(eq(projects.name, project), eq(approvals.gate, "publish")))
    .orderBy(desc(approvals.id)).get();
  return row?.decision === "approved" ? row.subject : null;
};

/** Approve (the latest decision counts). */
export const approveForPublishing = (db: StudioDb, project: string, runId: string, note?: string): void => {
  db.insert(approvals).values({
    projectId: ensureConversationOwner(db, project), gate: "publish", decision: "approved",
    subjectRef: runId, note: note ?? null, decidedAt: isoNow(),
  }).run();
};

/** Withdraw an approval: recorded as a new decision, so the history stays. */
export const withdrawApproval = (db: StudioDb, project: string, runId: string): void => {
  db.insert(approvals).values({
    projectId: ensureConversationOwner(db, project), gate: "publish", decision: "changes_requested",
    subjectRef: runId, note: "approval withdrawn", decidedAt: isoNow(),
  }).run();
};
