/**
 * Reading the toolkit's run event files from disk. Parsing and summarising live in src/lib/runSummary.ts.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { parseRunEvents, summarizeRun, type RunEvent, type RunSummary } from "@/lib/runSummary";
import { withLiveness } from "@/server/events/runLiveness";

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

/** The newest run in a runs/ folder, with "running" checked against the live process. */
export const latestRun = async (runsDir: string): Promise<RunSummary | null> => {
  const [newest] = await listRunFiles(runsDir);
  if (!newest) return null;
  return withLiveness(summarizeRun(await readRunEvents(newest)));
};

/**
 * The newest run that matches (e.g. the newest final render, whatever ran after it), looking back over at
 * most `limit` runs so a long history can't slow a page down.
 */
export const latestRunWhere = async (runsDir: string, match: (run: RunSummary) => boolean, limit = 25): Promise<RunSummary | null> => {
  for (const file of (await listRunFiles(runsDir)).slice(0, limit)) {
    const summary = summarizeRun(await readRunEvents(file));
    if (summary && match(summary)) return withLiveness(summary);
  }
  return null;
};

/** The newest run's events plus its checked summary (for a page's first view of a run in progress). */
export const latestRunSnapshot = async (runsDir: string): Promise<{ events: RunEvent[]; summary: RunSummary } | null> => {
  const [newest] = await listRunFiles(runsDir);
  if (!newest) return null;
  const events = await readRunEvents(newest);
  const summary = await withLiveness(summarizeRun(events));
  return summary ? { events, summary } : null;
};
