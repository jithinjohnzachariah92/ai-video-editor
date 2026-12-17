/**
 * Loads what the platform dashboard measures (lib/platformMetrics.ts) from the studio database and the
 * toolkit's run logs. Read-only. Each run log is parsed once and kept until its file changes (size or
 * modification time), so a page load reads only new or growing logs.
 */
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { desc, eq, max } from "drizzle-orm";

import {
  findingCode, type ApprovalRecord, type CheckRecord, type ExperimentRecord, type PlatformData, type ProjectRecord,
  type RunRecord, type TurnRecord, type UploadRecord,
} from "@/lib/platformMetrics";
import type { RunEvent } from "@/lib/runSummary";
import { channelIntelligence } from "@/server/analytics/intelligence";
import type { StudioDb } from "@/server/db/client";
import { agentTurns, approvals, experiments, projects, uploads, ytVideos } from "@/server/db/schema";
import { listRunFiles, readRunEvents } from "@/server/events/runEvents";
import { paths } from "@/server/workspace/paths";

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** One run log as a RunRecord. `folder` is the _working/<project> folder it sits in (_shared for toolkit-wide runs). */
export const runRecordOf = (events: RunEvent[], folder: string, projectNames: Set<string> = new Set()): RunRecord | null => {
  const start = events.find((e) => e.type === "run_started");
  if (!start) return null;
  const finished = events.find((e) => e.type === "run_finished");
  const failed = events.find((e) => e.type === "run_failed");
  const interrupted = events.find((e) => e.type === "run_interrupted");
  const status: RunRecord["status"] = failed ? (failed.stopped ? "stopped" : "failed") : interrupted ? "interrupted"
    : finished ? (finished.status === "ok" ? "ok" : "failed") : "running";
  const end = finished ?? failed ?? interrupted;
  const checks: CheckRecord[] = events.filter((e) => e.type === "check").map((e) => ({
    at: e.ts, file: str(e.file) ?? "", is4k: e.is_4k === true, lufs: num(e.loudness_lufs), peak: num(e.true_peak_dbfs),
    findings: (Array.isArray(e.findings) ? e.findings : []).flatMap((f: Record<string, unknown>) =>
      f && (f.level === "fix" || f.level === "warn") ? [{ level: f.level, ...findingCode(f) }] : []),
  }));
  const argv = Array.isArray(start.argv) ? start.argv.filter((a): a is string => typeof a === "string") : [];
  const args = argv.slice(1);
  // toolkit-wide runs (_shared) carry no project field; their first argument names it (ave package <project> ...)
  const named = args[0] && projectNames.has(args[0]) ? args[0] : null;
  return {
    id: start.run,
    project: str(start.project) ?? (folder === "_shared" ? named : folder),
    command: str(start.command) ?? "unknown",
    args,
    purpose: str(start.purpose),
    startedAt: start.ts,
    seconds: num(end?.seconds),
    status,
    error: str(failed?.error),
    shots: events.filter((e) => e.type === "shot_finished").map((e) => ({ cached: e.cached === true, seconds: num(e.seconds) ?? 0, length: num(e.length) ?? 0 })),
    checks,
  };
};

const cache = new Map<string, { key: string; record: RunRecord | null }>();

export const loadRuns = async (projectNames: Set<string>, workingDir: string = paths().working): Promise<RunRecord[]> => {
  let folders: string[];
  try {
    folders = (await readdir(workingDir, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];
  }
  const records: RunRecord[] = [];
  for (const folder of folders) {
    for (const file of await listRunFiles(join(workingDir, folder, "runs"))) {
      const s = await stat(file).catch(() => null);
      if (!s) continue;
      const key = `${s.size}:${s.mtimeMs}:${projectNames.size}`;
      let hit = cache.get(file);
      if (!hit || hit.key !== key) {
        hit = { key, record: runRecordOf(await readRunEvents(file).catch(() => []), folder, projectNames) };
        cache.set(file, hit);
      }
      if (hit.record) records.push(hit.record);
    }
  }
  return records.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
};

export const loadPlatformData = async (db: StudioDb): Promise<PlatformData> => {
  const projectRows: ProjectRecord[] = db.select({ name: projects.name, kind: projects.kind, createdAt: projects.createdAt }).from(projects).all();
  const turns: TurnRecord[] = db.select({
    project: projects.name, sessionId: agentTurns.sdkSessionId, scope: agentTurns.scope, source: agentTurns.source,
    status: agentTurns.status, startedAt: agentTurns.startedAt, endedAt: agentTurns.endedAt,
    inputTokens: agentTurns.inputTokens, outputTokens: agentTurns.outputTokens, cacheReadTokens: agentTurns.cacheReadTokens,
    cacheWriteTokens: agentTurns.cacheWriteTokens, costUsd: agentTurns.costUsd, limitHit: agentTurns.limitHit,
    planWindowStatus: agentTurns.planWindowStatus,
  }).from(agentTurns).leftJoin(projects, eq(agentTurns.projectId, projects.id)).orderBy(agentTurns.id).all();
  const approvalRows: ApprovalRecord[] = db.select({
    project: projects.name, gate: approvals.gate, decision: approvals.decision, subject: approvals.subjectRef, decidedAt: approvals.decidedAt,
  }).from(approvals).innerJoin(projects, eq(approvals.projectId, projects.id)).all();
  const uploadRows: UploadRecord[] = db.select({
    project: projects.name, status: uploads.status, startedAt: uploads.startedAt, finishedAt: uploads.finishedAt,
    bytes: uploads.totalBytes, thumbnailStatus: uploads.thumbnailStatus,
  }).from(uploads).innerJoin(projects, eq(uploads.projectId, projects.id)).all();
  const experimentRows: ExperimentRecord[] = db.select({
    kind: experiments.kind, trait: experiments.trait, value: experiments.value, metric: experiments.metric, target: experiments.target,
    status: experiments.status, startedAt: experiments.startedAt, hypothesis: experiments.hypothesis,
  }).from(experiments).orderBy(desc(experiments.id)).all();
  const syncedAt = db.select({ at: max(ytVideos.syncedAt) }).from(ytVideos).get()?.at ?? null;
  const { records, insights } = channelIntelligence(db);
  return {
    projects: projectRows, runs: await loadRuns(new Set(projectRows.map((p) => p.name))), turns, approvals: approvalRows, uploads: uploadRows,
    videos: records, insights, experiments: experimentRows, syncedAt,
  };
};
