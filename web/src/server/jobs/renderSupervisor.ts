/**
 * Keeps renders going and closes the loop when they end, whatever happened to the agent or the studio.
 *
 * Runs at studio start and every minute, and straight away when a watched run ends (projectWatcher).
 * For each project's newest render run, once (recorded in run_notices):
 * - interrupted by the system (logout, restart, crash): resume it, detached. Shots are cached, so it
 *   continues where it stopped and costs no plan usage. After MAX_RESUMES interruptions in a row it
 *   stops trying and says so.
 * - finished or failed: if someone has the project open, wake the agent to check it and report
 *   (the creator is there); otherwise leave a notice with a button to ask the agent. Nothing uses the
 *   creator's plan while they are away.
 * - stopped by the user, or a test render (`--test`): nothing to do.
 */
import { execFile } from "node:child_process";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import { eq } from "drizzle-orm";

import type { Notice } from "@/server/agent/agentEvents";
import { ensureConversationOwner } from "@/server/agent/sessionStore";
import type { StudioDb } from "@/server/db/client";
import { runNotices } from "@/server/db/schema";
import { listRunFiles, readRunEvents, summarizeRun, type RunSummary } from "@/server/events/runEvents";
import { withLiveness } from "@/server/events/runLiveness";
import { logger } from "@/server/logging/logger";
import { mediaHome, paths, projectRunsDir, repoRoot } from "@/server/workspace/paths";

export const MAX_RESUMES = 3;
const TOO_OLD_MS = 24 * 60 * 60 * 1000;
const CHECK_EVERY_MS = 60_000;

export interface SupervisorDeps {
  getDb: () => StudioDb;
  isBusy: (project: string) => boolean;
  wakeAgent: (project: string, message: string) => void;
  watching: (project: string) => boolean;
  resumeRender: (project: string, runId: string) => Promise<void>;
  postNotice: (project: string, notice: Notice) => void;
  clock?: () => number;
}

type Action = "woke_agent" | "posted_notice" | "resumed" | "gave_up" | "too_old";

const minutes = (seconds: number | null) =>
  seconds === null ? "" : seconds >= 90 ? ` in ${Math.round(seconds / 60)} min` : ` in ${Math.round(seconds)} s`;

const videoPath = (run: RunSummary) => run.outputs.find((o) => o.kind === "video")?.path ?? null;

/** The message that asks the agent to check a finished render. */
export const reviewMessage = (project: string, run: RunSummary): string =>
  run.status === "ok"
    ? `Studio: the render ${run.runId} of ${project} finished${minutes(run.seconds)}` +
      `${videoPath(run) ? ` (${videoPath(run)})` : ""}. Check the result (the frame check, 4K, loudness) and ` +
      "give me a short report: what's good, anything to fix."
    : `Studio: the render ${run.runId} of ${project} failed: ${run.error ?? "unknown error"}. Find out why from its ` +
      `events (_working/${project}/runs/${run.runId}.events.jsonl) and log, explain it briefly and propose a fix. ` +
      "Don't render again until I agree.";

/** How many interrupted runs in a row end with this one (following resume_of links). */
export const interruptionStreak = async (runsDir: string, run: RunSummary): Promise<number> => {
  let streak = 0;
  let current: RunSummary | null = run;
  const seen = new Set<string>();
  while (current && current.status === "interrupted" && !seen.has(current.runId)) {
    streak += 1;
    seen.add(current.runId);
    if (!current.resumeOf) break;
    try {
      current = await withLiveness(summarizeRun(await readRunEvents(join(runsDir, `${current.resumeOf}.events.jsonl`))));
    } catch {
      current = null;
    }
  }
  return streak;
};

export const createRenderSupervisor = (deps: SupervisorDeps) => {
  const clock = deps.clock ?? Date.now;
  const inFlight = new Set<string>();

  const recorded = (runId: string) =>
    deps.getDb().select({ runId: runNotices.runId }).from(runNotices).where(eq(runNotices.runId, runId)).get() !== undefined;

  const record = (project: string, run: RunSummary, action: Action) => {
    const db = deps.getDb();
    db.insert(runNotices).values({ runId: run.runId, projectId: ensureConversationOwner(db, project), status: run.status, action })
      .onConflictDoNothing().run();
  };

  /** Act once on a run that is no longer running. Safe to call repeatedly. */
  const handleRun = async (project: string, run: RunSummary): Promise<void> => {
    // only final renders are supervised: tests and app versions are quick, and the agent waits for them
    if (run.command !== "render" || run.purpose !== "final" || run.status === "running" || inFlight.has(run.runId)) return;
    if (recorded(run.runId)) return;
    inFlight.add(run.runId);
    try {
      const endedAt = Date.parse(run.finishedAt ?? run.startedAt ?? "");
      if (Number.isFinite(endedAt) && clock() - endedAt > TOO_OLD_MS) { // same machine clock as the toolkit
        record(project, run, "too_old");
        return;
      }
      if (run.status === "stopped") {
        record(project, run, "posted_notice");
        return;
      }
      if (run.status === "interrupted") {
        const streak = await interruptionStreak(projectRunsDir(project), run);
        if (streak > MAX_RESUMES) {
          record(project, run, "gave_up");
          deps.postNotice(project, {
            tone: "warn",
            text: `The render was interrupted ${streak} times in a row, so it isn't being resumed automatically ` +
              `(${run.shotsDone}/${run.shotsTotal ?? "?"} shots done). Use Resume render when the Mac can stay awake.`,
            action: { label: "Ask the agent to look into it", message: `Studio: the render of ${project} keeps getting interrupted (${run.error ?? "no reason recorded"}). Check its events and logs and tell me what's happening.` },
          });
          return;
        }
        await deps.resumeRender(project, run.runId); // recorded only once it really started: a failure is retried
        record(project, run, "resumed");
        deps.postNotice(project, {
          tone: "info",
          text: `The render was interrupted (${run.error ?? "the process ended"}) at ${run.shotsDone}/${run.shotsTotal ?? "?"} shots. ` +
            "Resuming it now; finished shots are cached, so it continues where it stopped.",
        });
        return;
      }
      // ok or failed
      if (deps.watching(project)) {
        if (deps.isBusy(project)) return; // not recorded: the next check tries again when the agent is free
        record(project, run, "woke_agent");
        deps.wakeAgent(project, reviewMessage(project, run));
        return;
      }
      record(project, run, "posted_notice");
      deps.postNotice(project, {
        tone: run.status === "ok" ? "ok" : "warn",
        text: run.status === "ok"
          ? `Render finished${minutes(run.seconds)}: ${run.shotsTotal ?? run.shotsDone} shots.`
          : `Render failed: ${run.error ?? "unknown error"}.`,
        action: { label: run.status === "ok" ? "Ask the agent to check it" : "Ask the agent why", message: reviewMessage(project, run) },
      });
    } catch (error) {
      logger.error("supervisor", `${project} ${run.runId}: couldn't act on the run`, error);
    } finally {
      inFlight.delete(run.runId);
    }
  };

  const latestRunOf = async (project: string): Promise<RunSummary | null> => {
    const [newest] = await listRunFiles(projectRunsDir(project));
    return newest ? withLiveness(summarizeRun(await readRunEvents(newest))) : null;
  };

  /** Look at every project's newest run. */
  const checkAll = async (): Promise<void> => {
    const names = (await readdir(paths().projects, { withFileTypes: true }).catch(() => []))
      .filter((e) => e.isDirectory() && !e.name.startsWith("_") && !e.name.startsWith("."))
      .map((e) => e.name);
    for (const project of names) {
      const run = await latestRunOf(project).catch(() => null);
      if (run) await handleRun(project, run);
    }
  };

  return { handleRun, checkAll, latestRunOf };
};

const execFileAsync = promisify(execFile);

/** Start `ave render <project> --detach --resume-of <run>` (returns once the background render is launched). */
export const resumeRenderDetached = async (project: string, runId: string): Promise<void> => {
  await execFileAsync(join(repoRoot(), "bin", "ave"), ["render", project, "--detach", "--resume-of", runId], {
    cwd: repoRoot(), env: { ...process.env, AVE_HOME: mediaHome() }, timeout: 60_000,
  });
  logger.info(`studio ${project}`, `resumed render ${runId} (detached)`);
};

/** Run the supervisor now and every minute (once per process). */
export const startRenderSupervisor = (supervisor: ReturnType<typeof createRenderSupervisor>): void => {
  const store = globalThis as typeof globalThis & { __studioSupervisor?: NodeJS.Timeout };
  if (store.__studioSupervisor) return;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await supervisor.checkAll();
    } catch (error) {
      logger.error("supervisor", "check failed", error);
    } finally {
      running = false;
    }
  };
  store.__studioSupervisor = setInterval(() => void tick(), CHECK_EVERY_MS);
  void tick();
};
