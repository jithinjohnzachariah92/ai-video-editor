/**
 * Is a run that looks "running" really still running? A run killed outright (power loss, SIGKILL)
 * never writes a terminal event, so its file alone would say "running" forever.
 *
 * We check the process by identity, not just its id: ids are reused after a restart, so the process
 * must exist AND be a toolkit process (its command line runs `ave`). A paused process (the Mac asleep)
 * still exists, so it stays "running" and simply continues on wake.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";

import type { RunSummary } from "@/lib/runSummary";

const run = promisify(execFile);

/** True when `pid` is a live toolkit process. */
export const isToolkitProcess = async (pid: number): Promise<boolean> => {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  try {
    const { stdout } = await run("ps", ["-o", "command=", "-p", String(pid)], { timeout: 5000 });
    return /(^|[\s/])ave(\s|$)|-m ave(\s|$)/.test(stdout);
  } catch {
    return false; // ps exits non-zero when there is no such process
  }
};

/** The summary with "running" corrected to "interrupted" when its process is gone. */
export const withLiveness = async (summary: RunSummary | null): Promise<RunSummary | null> => {
  if (!summary || summary.status !== "running") return summary;
  if (summary.pid !== null && (await isToolkitProcess(summary.pid))) return summary;
  return { ...summary, status: "interrupted", error: "the process ended without finishing (restart, logout or crash)" };
};
