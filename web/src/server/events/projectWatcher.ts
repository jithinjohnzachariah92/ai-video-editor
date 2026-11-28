/**
 * Watch what an open page shows, while someone is watching it, and say what changed.
 *
 * One watcher per conversation (a project, or the Ideas space), started by the stream route and
 * stopped when the last tab leaves. Every second it:
 * - tails the newest toolkit run file and publishes its summary as `run` (live progress), checking the
 *   process is still alive when the file goes quiet; a run that ends or dies is handed to the render
 *   supervisor (resume, notices);
 * - takes a fingerprint of the files the page renders and publishes `changed` with the topics that
 *   differ, so the browser re-renders exactly when the server's view of the files changed.
 *
 * The server decides what changed; the browser never infers it from agent status or clocks. A new
 * page or panel only needs its files listed under a topic in `topicFiles`.
 * Polling is used on purpose: simple, robust on macOS, and the watched files are few and small.
 */
import { open, readdir, stat } from "node:fs/promises";
import { join } from "node:path";

import { now } from "@/server/agent/agentEvents";
import { listenerCount, publish } from "@/server/agent/eventBus";
import { listRunFiles, parseRunEvents, readRunEvents, summarizeRun, type RunEvent, type RunSummary } from "@/server/events/runEvents";
import { withLiveness } from "@/server/events/runLiveness";
import { logger } from "@/server/logging/logger";
import { paths, projectRunsDir } from "@/server/workspace/paths";
import { IDEAS_SPACE } from "@/server/workspace/projectNames";

const POLL_MS = 1000;
/** A running run whose file has been quiet this long gets its process checked (then every this often). */
const LIVENESS_AFTER_MS = 10_000;

/**
 * Called when a watched run ends or its process is found dead (set by the render supervisor at startup).
 * Kept on globalThis like the other process-wide state: Next.js loads the startup code and the route
 * handlers as separate module instances, so a module-level variable would not be shared.
 */
type RunSettledHandler = (key: string, summary: RunSummary) => void;
const handlers = globalThis as typeof globalThis & { __studioRunSettled?: RunSettledHandler };
export const setRunSettledHandler = (handler: RunSettledHandler): void => {
  handlers.__studioRunSettled = handler;
};

export type Topic = "storyboard" | "renders" | "proposals" | "youtube" | "projects" | "ideas";

/**
 * The files behind each topic, as entries to fingerprint: a path (its mtime and size), "dir:<path>"
 * (a folder's files) or "others:<projects dir>|<self>" (every other project's storyboard and renders).
 */
export const topicFiles = (key: string): Partial<Record<Topic, string[]>> => {
  const { projects } = paths();
  if (key === IDEAS_SPACE) {
    return { ideas: [join(projects, IDEAS_SPACE, "ideas.json")], projects: [`others:${projects}`] };
  }
  const dir = join(projects, key);
  return {
    storyboard: [join(dir, "storyboard.json"), join(dir, "project.json")],
    renders: [`dir:${join(dir, "renders")}`],
    proposals: [join(dir, "shorts_proposals.json")],
    // the YouTube package and thumbnail options the agent writes (the YouTube page shows them)
    youtube: [join(dir, "package.json"), `dir:${join(dir, "thumbnails")}`],
    // other projects appear, change or render (the Shorts card lists the ones linked to this one)
    projects: [`others:${projects}|${key}`],
  };
};

const fileStamp = async (file: string): Promise<string> => {
  try {
    const s = await stat(file);
    return `${s.mtimeMs}:${s.size}`;
  } catch {
    return "-";
  }
};

const dirNames = async (dir: string): Promise<string[]> =>
  (await readdir(dir, { withFileTypes: true }).catch(() => [])).map((e) => e.name).sort();

/** Every other project's storyboard and render folder, so a short being made or rendered shows up. */
const othersStamp = async (projectsDir: string, self?: string): Promise<string> => {
  const names = (await dirNames(projectsDir)).filter((n) => !n.startsWith(".") && !n.startsWith("_") && n !== self);
  const stamps = await Promise.all(names.map(async (n) =>
    `${n}=${await fileStamp(join(projectsDir, n, "storyboard.json"))}/${await fileStamp(join(projectsDir, n, "project.json"))}` +
    `/${await fileStamp(join(projectsDir, n, "renders"))}`));
  return stamps.join(",");
};

const entryStamp = async (entry: string): Promise<string> => {
  if (entry.startsWith("dir:")) {
    const dir = entry.slice(4);
    const names = await dirNames(dir);
    return `${names.join(",")}|${(await Promise.all(names.map((n) => fileStamp(join(dir, n))))).join(",")}`;
  }
  if (entry.startsWith("others:")) {
    const [dir, self] = entry.slice(7).split("|");
    return othersStamp(dir, self);
  }
  return fileStamp(entry);
};

export type Fingerprint = Partial<Record<Topic, string>>;

export const fingerprint = async (key: string): Promise<Fingerprint> => {
  const result: Fingerprint = {};
  for (const [topic, entries] of Object.entries(topicFiles(key)) as [Topic, string[]][]) {
    result[topic] = (await Promise.all(entries.map(entryStamp))).join("\n");
  }
  return result;
};

/** Topics whose fingerprint differs. */
export const changedTopics = (before: Fingerprint, after: Fingerprint): Topic[] =>
  (Object.keys(after) as Topic[]).filter((topic) => before[topic] !== after[topic]);

interface Watch {
  timer: NodeJS.Timeout;
  runFile: string | null;
  runOffset: number;
  runEvents: RunEvent[];
  run: RunSummary | null;
  lastRunChange: number;
  lastLivenessCheck: number;
  print: Fingerprint;
  polling: boolean;
  lastError: string | null;
}

const store = globalThis as typeof globalThis & { __studioWatches?: Map<string, Watch> };
const watches = (store.__studioWatches ??= new Map<string, Watch>());

const readNew = async (file: string, offset: number): Promise<{ text: string; offset: number }> => {
  const size = (await stat(file)).size;
  if (size <= offset) return { text: "", offset: size < offset ? 0 : offset };
  const handle = await open(file, "r");
  try {
    const buffer = Buffer.alloc(size - offset);
    await handle.read(buffer, 0, buffer.length, offset);
    const text = buffer.toString("utf8");
    const complete = text.lastIndexOf("\n") + 1; // keep a partly written last line for next time
    return { text: text.slice(0, complete), offset: offset + Buffer.byteLength(text.slice(0, complete)) };
  } finally {
    await handle.close();
  }
};

const publishRun = (key: string, watch: Watch, summary: RunSummary | null) => {
  const settledNow = watch.run?.status === "running" && summary !== null && summary.status !== "running";
  watch.run = summary;
  publish(key, { at: now(), kind: "run", summary });
  if (settledNow && summary) handlers.__studioRunSettled?.(key, summary);
};

const tailRuns = async (key: string, watch: Watch) => {
  const [newest] = await listRunFiles(projectRunsDir(key));
  if (!newest) return;
  if (newest !== watch.runFile) {
    watch.runFile = newest; // a new run started: read it from the start
    watch.runOffset = 0;
    watch.runEvents = [];
  }
  const { text, offset } = await readNew(newest, watch.runOffset);
  watch.runOffset = offset;
  const fresh = parseRunEvents(text);
  const clock = Date.now();
  if (fresh.length) {
    watch.runEvents = [...watch.runEvents, ...fresh];
    watch.lastRunChange = clock;
    publishRun(key, watch, summarizeRun(watch.runEvents));
    return;
  }
  // quiet file + "running": make sure the process still exists (a killed run never says so itself)
  if (watch.run?.status === "running" && clock - watch.lastRunChange > LIVENESS_AFTER_MS
      && clock - watch.lastLivenessCheck > LIVENESS_AFTER_MS) {
    watch.lastLivenessCheck = clock;
    const checked = await withLiveness(watch.run);
    if (checked && checked.status !== "running") publishRun(key, watch, checked);
  }
};

/** The newest run as the page should first see it (summary of the whole file, liveness checked). */
export const currentRun = async (key: string): Promise<RunSummary | null> => {
  const watch = watches.get(key);
  if (watch?.run) return watch.run;
  const [newest] = await listRunFiles(projectRunsDir(key));
  return newest ? withLiveness(summarizeRun(await readRunEvents(newest))) : null;
};

const poll = async (key: string, watch: Watch) => {
  if (listenerCount(key) === 0) {
    clearInterval(watch.timer);
    watches.delete(key);
    return;
  }
  if (watch.polling) return; // a slow disk must not stack polls
  watch.polling = true;
  try {
    await tailRuns(key, watch);
    const print = await fingerprint(key);
    const topics = changedTopics(watch.print, print);
    watch.print = print;
    if (topics.length) publish(key, { at: now(), kind: "changed", topics });
    watch.lastError = null;
  } catch (error) {
    const message = (error as Error).message;
    if (message !== watch.lastError) logger.warn("watch", `${key}: polling failed (will keep trying)`, error);
    watch.lastError = message;
  } finally {
    watch.polling = false;
  }
};

/** Start watching (idempotent). The newest run is read whole, so a page opened mid-render sees its progress. */
export const watchProject = async (key: string): Promise<void> => {
  if (watches.has(key)) return;
  const [newest] = await listRunFiles(projectRunsDir(key));
  // one read: the offset is exactly what was parsed, so nothing written meanwhile is skipped
  const { text, offset } = newest ? await readNew(newest, 0) : { text: "", offset: 0 };
  const events = parseRunEvents(text);
  const watch: Watch = {
    runFile: newest ?? null,
    runOffset: offset,
    runEvents: events,
    run: await withLiveness(summarizeRun(events)),
    lastRunChange: Date.now(),
    lastLivenessCheck: 0,
    print: await fingerprint(key),
    polling: false,
    lastError: null,
    timer: setInterval(() => void poll(key, watch), POLL_MS),
  };
  if (watches.has(key)) { // another tab started one while we were reading
    clearInterval(watch.timer);
    return;
  }
  watches.set(key, watch);
};
