/**
 * The studio's logger: one line per event to the terminal and to a size-capped, rotating file
 * (<media>/_working/_shared/logs/studio.log, then .1, .2). It works however the studio was started
 * (bin/start-agent, npm run dev, npm start), so logging never depends on shell redirection.
 * Next.js's own request lines still go to the terminal only; this file holds what matters.
 */
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";

import { paths } from "@/server/workspace/paths";

export const MAX_LOG_BYTES = 5 * 1024 * 1024;
export const KEPT_LOGS = 3;

type Level = "info" | "warn" | "error";

export const logFile = (): string => join(paths().sharedWorking, "logs", "studio.log");

/** studio.log -> studio.log.1 -> ... -> studio.log.<KEPT_LOGS - 1>; the oldest is overwritten. */
const rotate = (file: string) => {
  for (let i = KEPT_LOGS - 1; i >= 1; i -= 1) {
    const from = i === 1 ? file : `${file}.${i - 1}`;
    if (existsSync(from)) renameSync(from, `${file}.${i}`);
  }
};

const toFile = (line: string) => {
  try {
    const file = logFile();
    mkdirSync(join(file, ".."), { recursive: true });
    if (existsSync(file) && statSync(file).size > MAX_LOG_BYTES) rotate(file);
    appendFileSync(file, `${line}\n`, "utf8");
  } catch {
    // the log must never break the studio; the terminal copy still exists
  }
};

const detail = (error: unknown): string =>
  error instanceof Error ? `${error.message}${error.stack ? `\n${error.stack.split("\n").slice(1, 6).join("\n")}` : ""}` : String(error);

const write = (level: Level, scope: string, message: string, error?: unknown) => {
  const text = `${message}${error === undefined ? "" : `: ${detail(error)}`}`;
  const line = `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} [${scope}] ${text}`;
  toFile(line);
  const terminal = `[${scope}] ${text}`;
  if (level === "error") console.error(terminal);
  else if (level === "warn") console.warn(terminal);
  else console.log(terminal);
};

export const logger = {
  info: (scope: string, message: string) => write("info", scope, message),
  warn: (scope: string, message: string, error?: unknown) => write("warn", scope, message, error),
  error: (scope: string, message: string, error?: unknown) => write("error", scope, message, error),
};
