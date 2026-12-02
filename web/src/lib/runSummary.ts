/**
 * Pure helpers for the toolkit's run events (JSON lines from ave/run_events.py), shared by the
 * server and the browser. No filesystem access here.
 *
 * Each line: {"ts", "run", "seq", "type", ...fields}. Unknown types are kept (forward compatible),
 * and a partly written last line is skipped, so a file can be read while a render is still running.
 */
export type RunEventType =
  | "run_started" | "run_finished" | "run_failed" | "run_interrupted"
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

/**
 * running: no terminal event yet (the server also checks the process is alive, see runLiveness.ts);
 * interrupted: the system ended it (resumable); stopped: the user stopped it; failed; ok.
 */
export type RunStatus = "running" | "ok" | "failed" | "stopped" | "interrupted";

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
  /** "test" for previews (`ave render --test`), "final" otherwise. */
  /** final = the video; test = a preview; app = the version without music for the YouTube app. */
  purpose: "final" | "test" | "app";
  /** Process id from run_started (for liveness and Stop). */
  pid: number | null;
  /** Run id this one resumes, when it was restarted after an interruption. */
  resumeOf: string | null;
  /** Shots actually encoded (not cached) and the seconds they took: the basis for a time-left estimate. */
  encodedShots: number;
  encodeSeconds: number;
}

/** Seconds left for a running render, from its own pace (no clocks involved), or null if unknown yet. */
export const secondsLeft = (run: RunSummary): number | null => {
  if (run.status !== "running" || !run.shotsTotal || run.encodedShots === 0) return null;
  return Math.max(0, Math.round((run.shotsTotal - run.shotsDone) * (run.encodeSeconds / run.encodedShots)));
};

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
  const ended = events.find((e) => e.type === "run_finished" || e.type === "run_failed" || e.type === "run_interrupted");
  const encoded = events.filter((e) => e.type === "shot_finished" && e.cached !== true);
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
    status: !ended ? "running"
      : ended.type === "run_interrupted" ? "interrupted"
      : ended.type === "run_failed" ? (ended.stopped === true ? "stopped" : "failed")
      : "ok",
    startedAt: started?.ts ?? first.ts,
    finishedAt: ended?.ts ?? null,
    seconds: typeof ended?.seconds === "number" ? ended.seconds : null,
    error: typeof ended?.error === "string" ? ended.error : typeof ended?.reason === "string" ? `interrupted (${ended.reason})` : null,
    shotsDone: events.filter((e) => e.type === "shot_finished").length,
    shotsTotal: typeof timeline?.shots === "number" ? timeline.shots : null,
    currentStage: ended ? null : [...openStages.keys()].pop() ?? (last.type === "run_started" ? "starting" : null),
    outputs: events
      .filter((e) => e.type === "output" && typeof e.path === "string")
      .map((e) => ({ kind: String(e.kind ?? "file"), path: String(e.path) })),
    purpose: started?.purpose === "test" || started?.purpose === "app" ? started.purpose : "final",
    pid: typeof started?.pid === "number" ? started.pid : null,
    resumeOf: typeof started?.resume_of === "string" ? started.resume_of : null,
    encodedShots: encoded.length,
    encodeSeconds: encoded.reduce((sum, e) => sum + (typeof e.seconds === "number" ? e.seconds : 0), 0),
  };
};
