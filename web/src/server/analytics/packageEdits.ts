/**
 * Changes the creator made on YouTube after approving a package: their clearest signal of taste.
 *
 * Every finished upload keeps the exact metadata that went out (uploads.metadata); the analytics sync keeps
 * each video's current title and description (yt_videos). Where they differ after normalising what YouTube
 * itself changes (line endings, trailing spaces, blank-line runs, the < and > it strips), the creator edited
 * it in YouTube Studio. The agent reads these (creator_edits), proposes a playbook rule when a pattern shows,
 * and records the creator's answer (review_creator_edit), so the same edit isn't raised twice.
 */
import { createHash } from "node:crypto";

import { and, desc, eq, isNotNull } from "drizzle-orm";

import type { StudioDb } from "@/server/db/client";
import { creatorEditReviews, projects, uploads, ytVideos } from "@/server/db/schema";

export type EditedField = "title" | "description";

export interface PackageEdit {
  youtubeId: string;
  project: string;
  field: EditedField;
  approved: string;
  posted: string;
  /** For descriptions: the lines that changed, not the whole text. */
  removedLines: string[];
  addedLines: string[];
  uploadedAt: string | null;
  /** When the studio last saw the posted text (the analytics sync). */
  seenAt: string;
  review: { outcome: "learned" | "one_off"; note: string | null } | null;
}

const MAX_LINES = 8;

/** Text as YouTube would keep it, so only the creator's own changes count. */
export const normaliseText = (field: EditedField, value: string): string => {
  const unified = value.replace(/\r\n?/g, "\n").replace(/[<>]/g, "");
  if (field === "title") return unified.replace(/\s+/g, " ").trim();
  return unified.split("\n").map((l) => l.trimEnd()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
};

export const postedHash = (field: EditedField, posted: string): string =>
  createHash("sha1").update(normaliseText(field, posted)).digest("hex").slice(0, 16);

/** Lines only in `before` and lines only in `after` (longest common subsequence), each capped. */
export const changedLines = (before: string, after: string): { removed: string[]; added: string[] } => {
  const a = before.split("\n");
  const b = after.split("\n");
  const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const removed: string[] = [];
  const added: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i += 1; j += 1; } else if (lcs[i + 1][j] >= lcs[i][j + 1]) { removed.push(a[i]); i += 1; } else { added.push(b[j]); j += 1; }
  }
  removed.push(...a.slice(i));
  added.push(...b.slice(j));
  const keep = (lines: string[]) => lines.filter((l) => l.trim()).slice(0, MAX_LINES);
  return { removed: keep(removed), added: keep(added) };
};

const snippetText = (metadata: unknown, field: EditedField): string | null => {
  const snippet = (metadata as { snippet?: Record<string, unknown> } | null)?.snippet;
  const value = snippet?.[field];
  return typeof value === "string" ? value : null;
};

/**
 * Every approved title or description that differs on YouTube now. The newest finished upload of each video
 * is what was approved; videos the sync hasn't seen yet are skipped. Pass `project` for one project's edits.
 */
export const packageEdits = (db: StudioDb, opts: { project?: string; unreviewedOnly?: boolean } = {}): PackageEdit[] => {
  const rows = db.select({
    youtubeId: uploads.youtubeId, metadata: uploads.metadata, finishedAt: uploads.finishedAt, project: projects.name,
    title: ytVideos.title, description: ytVideos.description, syncedAt: ytVideos.syncedAt,
  }).from(uploads)
    .innerJoin(projects, eq(uploads.projectId, projects.id))
    .innerJoin(ytVideos, eq(ytVideos.youtubeId, uploads.youtubeId))
    .where(and(eq(uploads.status, "done"), isNotNull(uploads.youtubeId), ...(opts.project ? [eq(projects.name, opts.project)] : [])))
    .orderBy(desc(uploads.id)).all();

  const reviews = new Map(db.select().from(creatorEditReviews).all()
    .map((r) => [`${r.youtubeId}|${r.field}|${r.postedHash}`, { outcome: r.outcome, note: r.note }]));
  const seen = new Set<string>();
  const edits: PackageEdit[] = [];
  for (const row of rows) {
    if (!row.youtubeId || seen.has(row.youtubeId)) continue; // the newest upload of a video is what was approved
    seen.add(row.youtubeId);
    for (const field of ["title", "description"] as const) {
      const approved = snippetText(row.metadata, field);
      const posted = field === "title" ? row.title : row.description;
      if (approved === null || posted === null) continue;
      if (normaliseText(field, approved) === normaliseText(field, posted)) continue;
      const review = reviews.get(`${row.youtubeId}|${field}|${postedHash(field, posted)}`) ?? null;
      if (opts.unreviewedOnly && review) continue;
      const lines = field === "description"
        ? changedLines(normaliseText(field, approved), normaliseText(field, posted))
        : { removed: [], added: [] };
      edits.push({
        youtubeId: row.youtubeId, project: row.project, field, approved, posted,
        removedLines: lines.removed, addedLines: lines.added, uploadedAt: row.finishedAt, seenAt: row.syncedAt, review,
      });
    }
  }
  return edits;
};

/** Records the creator's answer to an edit (as currently posted). Returns false if there's no such edit. */
export const reviewPackageEdit = (db: StudioDb, youtubeId: string, field: EditedField, outcome: "learned" | "one_off", note?: string): boolean => {
  const edit = packageEdits(db).find((e) => e.youtubeId === youtubeId && e.field === field);
  if (!edit) return false;
  db.insert(creatorEditReviews).values({ youtubeId, field, postedHash: postedHash(field, edit.posted), outcome, note: note ?? null })
    .onConflictDoUpdate({ target: [creatorEditReviews.youtubeId, creatorEditReviews.field, creatorEditReviews.postedHash], set: { outcome, note: note ?? null } })
    .run();
  return true;
};
