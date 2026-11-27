/**
 * Storage actions for the storage screen. Only regenerable files are removed without a separate
 * confirmation step: clearing deletes _working/<project>/; archiving clears it and marks the project
 * archived (storyboard, conversation, manifests and exports are kept). Inputs are never touched.
 */
import { rm } from "node:fs/promises";

import { eq } from "drizzle-orm";

import type { StudioDb } from "@/server/db/client";
import { projects } from "@/server/db/schema";
import { ensureConversationOwner } from "@/server/agent/sessionStore";
import { assertProjectName } from "@/server/workspace/projectNames";
import { projectWorkingDir } from "@/server/workspace/paths";
import { folderSize } from "@/server/workspace/projects";

export type StorageAction = "clear" | "archive" | "unarchive";

export interface StorageResult {
  action: StorageAction;
  freedBytes: number;
}

export const clearWorkingFiles = async (project: string): Promise<number> => {
  const dir = projectWorkingDir(assertProjectName(project));
  const bytes = await folderSize(dir);
  await rm(dir, { recursive: true, force: true });
  return bytes;
};

export const applyStorageAction = async (db: StudioDb, project: string, action: StorageAction): Promise<StorageResult> => {
  assertProjectName(project);
  const id = ensureConversationOwner(db, project);
  if (action === "unarchive") {
    db.update(projects).set({ status: "active", archivedAt: null }).where(eq(projects.id, id)).run();
    return { action, freedBytes: 0 };
  }
  const freedBytes = await clearWorkingFiles(project);
  if (action === "archive") {
    db.update(projects).set({ status: "archived", archivedAt: new Date().toISOString() }).where(eq(projects.id, id)).run();
  }
  return { action, freedBytes };
};

export const projectStatuses = (db: StudioDb): Map<string, "active" | "archived"> =>
  new Map(db.select({ name: projects.name, status: projects.status }).from(projects).where(eq(projects.kind, "project")).all()
    .map((r) => [r.name, r.status]));
