/**
 * Opens the studio database (<media workspace>/studio.db) and applies pending migrations from drizzle/.
 * One connection per server process; WAL mode so the UI can read while a job writes.
 */
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

import * as schema from "@/server/db/schema";
import { paths } from "@/server/workspace/paths";

export type StudioDb = BetterSQLite3Database<typeof schema>;

const migrationsFolder = (): string => process.env.STUDIO_MIGRATIONS ?? join(process.cwd(), "drizzle");

export const openDatabase = (file: string = paths().database): StudioDb => {
  mkdirSync(dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: migrationsFolder() });
  return db;
};

// on globalThis: Next.js may load this module more than once (startup code, route handlers, dev reloads)
const store = globalThis as typeof globalThis & { __studioDb?: StudioDb };

/** The process-wide database connection, opened (and migrated) on first use. */
export const getDb = (): StudioDb => (store.__studioDb ??= openDatabase());
