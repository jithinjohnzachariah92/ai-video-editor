/**
 * Follow a project's toolkit runs while someone is watching: poll _working/<project>/runs/ and
 * publish new event lines to the project's channel. Polling (1 s) is simple and robust on macOS;
 * the files are small and append-only.
 */
import { open, stat } from "node:fs/promises";

import { now } from "@/server/agent/agentEvents";
import { listenerCount, publish } from "@/server/agent/eventBus";
import { listRunFiles, parseRunEvents } from "@/server/events/runEvents";
import { projectRunsDir } from "@/server/workspace/paths";

const POLL_MS = 1000;

interface Tail {
  timer: NodeJS.Timeout;
  file: string | null;
  offset: number;
}

const store = globalThis as typeof globalThis & { __studioTails?: Map<string, Tail> };
const tails = (store.__studioTails ??= new Map<string, Tail>());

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

const poll = async (project: string, tail: Tail) => {
  if (listenerCount(project) === 0) {
    clearInterval(tail.timer);
    tails.delete(project);
    return;
  }
  const [newest] = await listRunFiles(projectRunsDir(project));
  if (!newest) return;
  if (newest !== tail.file) {
    // a new run started: begin at its start so the UI sees run_started
    tail.file = newest;
    tail.offset = 0;
  }
  const { text, offset } = await readNew(newest, tail.offset);
  tail.offset = offset;
  for (const event of parseRunEvents(text)) publish(project, { at: now(), kind: "run_event", event });
};

/** Start following a project's runs (idempotent). It stops itself when nobody is listening. */
export const followRuns = async (project: string): Promise<void> => {
  if (tails.has(project)) return;
  const [newest] = await listRunFiles(projectRunsDir(project));
  // start at the end of the current file: history is loaded separately
  const offset = newest ? (await stat(newest)).size : 0;
  const tail: Tail = { file: newest ?? null, offset, timer: setInterval(() => void poll(project, tail).catch(() => {}), POLL_MS) };
  tails.set(project, tail);
};
