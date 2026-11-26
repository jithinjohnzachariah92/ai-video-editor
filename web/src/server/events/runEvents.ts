/**
 * Reading the toolkit's run events: JSON lines written by ave/run_events.py, one file per run.
 *
 * Each line: {"ts", "run", "seq", "type", ...fields}. Unknown types are kept (forward compatible),
 * and a partly written last line is skipped, so a file can be read while a render is still running.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

export type RunEventType =
  | "run_started" | "run_finished" | "run_failed"
  | "stage_started" | "stage_finished" | "stage_failed"
  | "shot_started" | "shot_finished"
  | "map_clip_started" | "map_clip_finished"
  | "timeline" | "clip_scanned" | "check" | "output" | "warning" | "stabilize_analysis";

export interface RunEvent {
  ts: string;
  run: string;
  seq: number;
  type: RunEventType | (string & {});
  [field: string]: unknown;
}

export type RunStatus = "running" | "ok" | "failed";

export interface RunSummary {
  runId: string;
  command: string | null;
  status: RunStatus;
  startedAt: string | null;
  finishedAt: string | null;
  seconds: number | null;
  error: string | null;
  /** Shots done / total, from shot_finished events (render runs only). */
  shotsDone: number;
  shotsTotal: number | null;
  currentStage: string | null;
  outputs: { kind: string; path: string }[];
}

const isRunEvent = (value: unknown): value is RunEvent =>
  typeof value === "object" && value !== null &&
  typeof (value as RunEvent).type === "string" && typeof (value as RunEvent).seq === "number";

/** Parse a JSON-lines events text. Malformed or partial lines are ignored. */
export const parseRunEvents = (text: string): RunEvent[] =>
  text
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .flatMap((line) => {
      try {
        const value: unknown = JSON.parse(line);
        return isRunEvent(value) ? [value] : [];
      } catch {
        return [];
      }
    })
    .sort((a, b) => a.seq - b.seq);

/** Fold a run's events into what a UI needs: status, progress, current stage, outputs. */
export const summarizeRun = (events: RunEvent[]): RunSummary | null => {
  if (events.length === 0) return null;
  const first = events[0];
  const last = events[events.length - 1];
  const started = events.find((e) => e.type === "run_started");
  const ended = events.find((e) => e.type === "run_finished" || e.type === "run_failed");
  const timeline = events.find((e) => e.type === "timeline");
  const openStages = new Map<string, true>();
  for (const e of events) {
    const stage = typeof e.stage === "string" ? e.stage : null;
    if (!stage) continue;
    if (e.type === "stage_started") openStages.set(stage, true);
    if (e.type === "stage_finished" || e.type === "stage_failed") openStages.delete(stage);
  }
  return {
    runId: first.run,
    command: typeof started?.command === "string" ? started.command : null,
    status: !ended ? "running" : ended.type === "run_failed" ? "failed" : "ok",
    startedAt: started?.ts ?? first.ts,
    finishedAt: ended?.ts ?? null,
    seconds: typeof ended?.seconds === "number" ? ended.seconds : null,
    error: typeof ended?.error === "string" ? ended.error : null,
    shotsDone: events.filter((e) => e.type === "shot_finished").length,
    shotsTotal: typeof timeline?.shots === "number" ? timeline.shots : null,
    currentStage: ended ? null : [...openStages.keys()].pop() ?? (last.type === "run_started" ? "starting" : null),
    outputs: events
      .filter((e) => e.type === "output" && typeof e.path === "string")
      .map((e) => ({ kind: String(e.kind ?? "file"), path: String(e.path) })),
  };
};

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
