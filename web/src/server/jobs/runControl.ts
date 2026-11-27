/**
 * The creator's controls for a toolkit run: Stop (marked as the user's choice, so it is not resumed)
 * and Resume (start it again; cached shots are kept).
 */
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { readRunEvents, summarizeRun } from "@/server/events/runEvents";
import { isToolkitProcess } from "@/server/events/runLiveness";
import { resumeRenderDetached } from "@/server/jobs/renderSupervisor";
import { logger } from "@/server/logging/logger";
import { projectRunsDir } from "@/server/workspace/paths";

const RUN_ID = /^\d{8}T\d{6}Z-[0-9a-f]{4}$/;

const runFile = (project: string, runId: string): string => {
  if (!RUN_ID.test(runId)) throw new Error(`"${runId}" isn't a run id`);
  const file = join(projectRunsDir(project), `${runId}.events.jsonl`);
  if (!existsSync(file)) throw new Error(`no run ${runId} in ${project}`);
  return file;
};

/** Stop a running run: write the stop marker, then signal its process group (the run and its ffmpeg). */
export const stopRun = async (project: string, runId: string): Promise<boolean> => {
  const file = runFile(project, runId);
  const run = summarizeRun(await readRunEvents(file));
  if (!run || run.status !== "running" || run.pid === null || !(await isToolkitProcess(run.pid))) return false;
  writeFileSync(`${file}.stop`, "stopped from the studio\n");
  try {
    process.kill(-run.pid, "SIGTERM"); // detached renders lead their own process group
  } catch {
    process.kill(run.pid, "SIGTERM");
  }
  logger.info(`studio ${project}`, `stop requested for run ${runId}`);
  return true;
};

/** Resume a render that was interrupted or stopped. */
export const resumeRun = async (project: string, runId: string): Promise<void> => {
  const run = summarizeRun(await readRunEvents(runFile(project, runId)));
  if (run?.command !== "render") throw new Error("only renders can be resumed");
  await resumeRenderDetached(project, runId);
};
