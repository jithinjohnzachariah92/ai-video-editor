/** Upload records (uploads table): one row per attempt, resumable, never two "done" for one render. */
import { and, desc, eq, gte, inArray } from "drizzle-orm";

import { ensureConversationOwner } from "@/server/agent/sessionStore";
import type { StudioDb } from "@/server/db/client";
import { projects, uploads } from "@/server/db/schema";
import type { FinalMetadata } from "@/server/youtube/packageFiles";

export type UploadRow = typeof uploads.$inferSelect;

const isoNow = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");

export const createUpload = (db: StudioDb, project: string, runId: string, filePath: string, totalBytes: number,
  metadata: FinalMetadata): number =>
  db.insert(uploads).values({
    projectId: ensureConversationOwner(db, project), runId, filePath, totalBytes, metadata,
    thumbnailPath: metadata.thumbnail, thumbnailStatus: metadata.thumbnail ? "pending" : "none",
  }).returning({ id: uploads.id }).get().id;

export const getUpload = (db: StudioDb, id: number): UploadRow | undefined =>
  db.select().from(uploads).where(eq(uploads.id, id)).get();

export const updateUpload = (db: StudioDb, id: number, changes: Partial<UploadRow>): void => {
  db.update(uploads).set(changes).where(eq(uploads.id, id)).run();
};

export const finishUpload = (db: StudioDb, id: number, changes: Partial<UploadRow>): void =>
  updateUpload(db, id, { ...changes, finishedAt: isoNow() });

/** The newest upload of a project (any status), with its project name. */
export const latestUpload = (db: StudioDb, project: string): UploadRow | undefined =>
  db.select({ upload: uploads }).from(uploads).innerJoin(projects, eq(uploads.projectId, projects.id))
    .where(eq(projects.name, project)).orderBy(desc(uploads.id)).get()?.upload;

/** The finished upload of this render, if it is already on YouTube. */
export const doneUploadFor = (db: StudioDb, project: string, runId: string): UploadRow | undefined =>
  db.select({ upload: uploads }).from(uploads).innerJoin(projects, eq(uploads.projectId, projects.id))
    .where(and(eq(projects.name, project), eq(uploads.runId, runId), eq(uploads.status, "done"))).get()?.upload;

/** YouTube links of projects already uploaded (newest done upload each), for {{link:...}} placeholders. */
export const youtubeLinks = (db: StudioDb, names: string[]): Record<string, string> => {
  if (names.length === 0) return {};
  const rows = db.select({ name: projects.name, youtubeId: uploads.youtubeId, id: uploads.id })
    .from(uploads).innerJoin(projects, eq(uploads.projectId, projects.id))
    .where(and(inArray(projects.name, names), eq(uploads.status, "done"))).orderBy(uploads.id).all();
  const links: Record<string, string> = {};
  for (const row of rows) if (row.youtubeId) links[row.name] = `https://youtu.be/${row.youtubeId}`;
  return links;
};

/** Uploads still in progress (to resume when the studio starts). */
export const unfinishedUploads = (db: StudioDb): UploadRow[] =>
  db.select().from(uploads).where(eq(uploads.status, "uploading")).all();

/** Uploads started since a moment (for the daily-limit display). */
export const uploadsSince = (db: StudioDb, sinceIso: string): number =>
  db.select({ id: uploads.id }).from(uploads).where(gte(uploads.startedAt, sinceIso)).all().length;

export const projectNameOf = (db: StudioDb, upload: UploadRow): string =>
  db.select({ name: projects.name }).from(projects).where(eq(projects.id, upload.projectId)).get()?.name ?? "unknown";

/** Recent uploads across projects, newest first (YouTube account page). */
export const recentUploads = (db: StudioDb, limit = 20): (UploadRow & { project: string })[] =>
  db.select({ upload: uploads, project: projects.name }).from(uploads).innerJoin(projects, eq(uploads.projectId, projects.id))
    .orderBy(desc(uploads.id)).limit(limit).all().map((r) => ({ ...r.upload, project: r.project }));
