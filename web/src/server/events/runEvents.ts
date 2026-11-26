/**
 * Reading the toolkit's run event files from disk. Parsing and summarising live in src/lib/runSummary.ts.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { parseRunEvents, summarizeRun, type RunEvent, type RunSummary } from "@/lib/runSummary";

export { parseRunEvents, summarizeRun, type RunEvent, type RunEventType, type RunStatus, type RunSummary } from "@/lib/runSummary";

export const readRunEvents = async (file: string): Promise<RunEvent[]> =>
  parseRunEvents(await readFile(file, "utf8"));

/** Event files in a runs/ folder, newest first (run ids start with a UTC timestamp). */
export const listRunFiles = async (runsDir: string): Promise<string[]> => {
  try {
    const names = await readdir(runsDir);
    return names.filter((n) => n.endsWith(".events.jsonl")).sort().reverse().map((n) => join(runsDir, n));
  } catch {
    return [];
  }
};

export const latestRun = async (runsDir: string): Promise<RunSummary | null> => {
  const [newest] = await listRunFiles(runsDir);
  if (!newest) return null;
  return summarizeRun(await readRunEvents(newest));
};
