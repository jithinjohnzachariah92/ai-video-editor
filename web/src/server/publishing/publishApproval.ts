/**
 * The creator's approvals, recorded per gate (approvals table); the latest decision for a gate counts.
 * - "publish": this final render may go to YouTube (subject = the render's run id). A new render or an
 *   edit after approval needs approving again (see lib/projectStage.ts).
 * - "package": this exact package may be uploaded with it (subject = "<run id>:<package hash>"), so any
 *   edit to the package after approval needs approving again.
 * Uploads (server/youtube/uploader.ts) happen only when both are approved for the same render.
 */
import { and, desc, eq } from "drizzle-orm";

import { ensureConversationOwner } from "@/server/agent/sessionStore";
import type { StudioDb } from "@/server/db/client";
import { approvals, projects } from "@/server/db/schema";

export type Gate = "publish" | "package";

const isoNow = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");

/** The approved subject for a gate, or null (never approved, or the latest decision withdrew it). */
export const approvedSubject = (db: StudioDb, project: string, gate: Gate): string | null => {
  const row = db.select({ subject: approvals.subjectRef, decision: approvals.decision })
    .from(approvals).innerJoin(projects, eq(approvals.projectId, projects.id))
    .where(and(eq(projects.name, project), eq(approvals.gate, gate)))
    .orderBy(desc(approvals.id)).get();
  return row?.decision === "approved" ? row.subject : null;
};

export const approve = (db: StudioDb, project: string, gate: Gate, subject: string, note?: string): void => {
  db.insert(approvals).values({
    projectId: ensureConversationOwner(db, project), gate, decision: "approved",
    subjectRef: subject, note: note ?? null, decidedAt: isoNow(),
  }).run();
};

/** Withdraw: recorded as a new decision, so the history stays. */
export const withdraw = (db: StudioDb, project: string, gate: Gate, subject: string): void => {
  db.insert(approvals).values({
    projectId: ensureConversationOwner(db, project), gate, decision: "changes_requested",
    subjectRef: subject, note: "approval withdrawn", decidedAt: isoNow(),
  }).run();
};

// the render approval, as the pages and the stage model use it
export const approvedRunId = (db: StudioDb, project: string): string | null => approvedSubject(db, project, "publish");

/** When the current publish approval was given, or null when nothing is approved now. */
export const approvedAt = (db: StudioDb, project: string): string | null => {
  const row = db.select({ decision: approvals.decision, decidedAt: approvals.decidedAt })
    .from(approvals).innerJoin(projects, eq(approvals.projectId, projects.id))
    .where(and(eq(projects.name, project), eq(approvals.gate, "publish")))
    .orderBy(desc(approvals.id)).get();
  return row?.decision === "approved" ? row.decidedAt : null;
};
export const approveForPublishing = (db: StudioDb, project: string, runId: string, note?: string): void =>
  approve(db, project, "publish", runId, note);
export const withdrawApproval = (db: StudioDb, project: string, runId: string): void => withdraw(db, project, "publish", runId);
