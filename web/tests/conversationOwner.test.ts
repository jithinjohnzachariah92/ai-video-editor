import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { describe, expect, it } from "vitest";

import { ensureConversationOwner } from "@/server/agent/sessionStore";
import { openDatabase } from "@/server/db/client";
import { projects } from "@/server/db/schema";
import { projectStatuses } from "@/server/storage/projectStorage";

describe("conversation owners", () => {
  it("stores the Ideas space as a space, and video queries skip it", () => {
    const db = openDatabase(join(mkdtempSync(join(tmpdir(), "db-")), "studio.db"));
    ensureConversationOwner(db, "_ideas");
    ensureConversationOwner(db, "reel");
    expect(db.select({ name: projects.name, kind: projects.kind }).from(projects).all())
      .toEqual([{ name: "_ideas", kind: "space" }, { name: "reel", kind: "project" }]);
    expect([...projectStatuses(db).keys()]).toEqual(["reel"]);
  });

  it("migrates an existing database: an old _ideas row becomes a space", () => {
    // a database as the previous release left it: only the first migration applied
    const dir = mkdtempSync(join(tmpdir(), "db-"));
    const oldMigrations = join(dir, "drizzle");
    cpSync(join(process.cwd(), "drizzle"), oldMigrations, { recursive: true });
    const journalFile = join(oldMigrations, "meta", "_journal.json");
    const journal = JSON.parse(readFileSync(journalFile, "utf8")) as { entries: { tag: string }[] };
    writeFileSync(journalFile, JSON.stringify({ ...journal, entries: journal.entries.slice(0, 1) }));
    const file = join(dir, "studio.db");
    const raw = new Database(file);
    migrate(drizzle(raw), { migrationsFolder: oldMigrations });
    raw.exec("INSERT INTO projects (name) VALUES ('_ideas'), ('reel')");
    raw.close();

    const db = openDatabase(file); // applies the new migrations
    expect(db.select({ name: projects.name, kind: projects.kind }).from(projects).all())
      .toEqual([{ name: "_ideas", kind: "space" }, { name: "reel", kind: "project" }]);
  });
});
