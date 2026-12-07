/**
 * The storyboard as the studio shows it (a picture per shot, cropped as the render keeps it) and the creator's
 * hand edits. Every edit goes through `bin/ave storyboard` - the same checks, atomic write and chapter handling
 * the agent uses - and is logged to projects/<name>/hand_edits.jsonl so the agent re-reads instead of working
 * from a stale memory of the storyboard (and the playbook can learn from repeated edits later).
 */
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { toMediaUrl } from "@/server/media/mediaFiles";
import { paths } from "@/server/workspace/paths";
import { assertProjectName } from "@/server/workspace/projectNames";
import { problemLines, runSafely, runToolkit, type ToolkitRunner } from "@/server/workspace/toolkit";

export interface ShotText {
  text: string;
  style: string;
  y: number | null;
}

export interface ShotView {
  number: number;
  kind: "clip" | "map";
  source: string;
  in: number | null;
  dur: number | null;
  speed: number;
  start: number | null;
  text: ShotText[];
  thumbnail: string | null;
  problem?: string;
}

export interface StoryboardView {
  format: string;
  shots: ShotView[];
  totalSeconds: number | null;
}

export type HandEdit =
  | { kind: "set"; shots: string; fields: Record<string, string | number | boolean> }
  | { kind: "move"; from: number; to: number }
  | { kind: "remove"; shots: string };

interface RawShot {
  clip?: string;
  in?: number;
  dur?: number;
  speed?: number;
  route?: { to?: string; overview?: boolean };
  text?: { text?: string; style?: string; y?: number }[];
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Shot rows with start times (a shot without "dur" plays to its clip's end, so later starts are unknown). */
export const shotRows = (shots: RawShot[]): { rows: Omit<ShotView, "thumbnail">[]; total: number | null } => {
  let cursor: number | null = 0;
  const rows = shots.map((shot, i) => {
    const speed = num(shot.speed) ?? 1;
    const dur = num(shot.dur);
    const row: Omit<ShotView, "thumbnail"> = {
      number: i + 1,
      kind: shot.route ? "map" : "clip",
      source: shot.route ? (shot.route.overview ? "Map: overview" : `Map: to ${shot.route.to ?? "?"}`) : shot.clip ?? "?",
      in: shot.route ? null : num(shot.in) ?? 0,
      dur,
      speed,
      start: cursor,
      text: (shot.text ?? []).filter((t) => typeof t?.text === "string")
        .map((t) => ({ text: t.text as string, style: t.style ?? "title", y: num(t.y) })),
    };
    cursor = cursor !== null && dur !== null ? cursor + dur / speed : null;
    return row;
  });
  return { rows, total: cursor };
};

const storyboardFile = (project: string) => join(paths().projects, assertProjectName(project), "storyboard.json");

export const loadStoryboardView = async (project: string, run: ToolkitRunner = runToolkit): Promise<StoryboardView> => {
  const storyboard = JSON.parse(readFileSync(storyboardFile(project), "utf8")) as { format?: string; shots?: RawShot[] };
  const { rows, total } = shotRows(Array.isArray(storyboard.shots) ? storyboard.shots : []);
  const thumbs = await runSafely(run, ["shot-thumbs", project]);
  const byShot = new Map<number, { path: string | null; problem?: string }>();
  if (thumbs.code === 0) {
    try {
      const parsed = JSON.parse(thumbs.stdout.trim().split("\n").pop() ?? "{}") as { shots?: { shot: number; path: string | null; problem?: string }[] };
      for (const s of parsed.shots ?? []) byShot.set(s.shot, s);
    } catch { /* pictures are a nicety: the storyboard still shows */ }
  }
  return {
    format: storyboard.format ?? "vertical",
    totalSeconds: total,
    shots: rows.map((row) => {
      const thumb = byShot.get(row.number);
      return { ...row, thumbnail: thumb?.path ? toMediaUrl(thumb.path) : null, ...(thumb?.problem ? { problem: thumb.problem } : {}) };
    }),
  };
};

/** `key=value` arguments for `ave storyboard set`: strings JSON-quoted so "12" stays text where it is text. */
export const assignmentArgs = (fields: Record<string, string | number | boolean>): string[] =>
  Object.entries(fields).map(([key, value]) => `${key}=${JSON.stringify(value)}`);

const FIELD = /^(in|dur|speed|crop_x|crop_y|zoom|mute|text\.\d+\.(text|y))$/;

/** Toolkit arguments for an edit, or the reason it isn't one the studio offers. */
export const toolkitArgs = (project: string, edit: HandEdit): string[] | string => {
  switch (edit.kind) {
    case "set": {
      const keys = Object.keys(edit.fields);
      if (!keys.length) return "nothing to change";
      const bad = keys.find((k) => !FIELD.test(k));
      if (bad) return `"${bad}" can't be edited here; ask the agent`;
      return ["storyboard", project, "set", String(edit.shots), ...assignmentArgs(edit.fields)];
    }
    case "move":
      return ["storyboard", project, "move", String(edit.from), String(edit.to)];
    case "remove":
      return ["storyboard", project, "remove", String(edit.shots)];
    default:
      return "unknown edit";
  }
};

/** Applies one hand edit through the toolkit; returns the problems (empty when saved). */
export const applyHandEdit = async (project: string, edit: HandEdit, run: ToolkitRunner = runToolkit): Promise<string[]> => {
  const args = toolkitArgs(project, edit);
  if (typeof args === "string") return [args];
  const result = await runSafely(run, args);
  if (result.code !== 0) return problemLines(result.stderr || result.stdout).map((l) => l.replace(/^storyboard: /, ""));
  appendFileSync(join(paths().projects, project, "hand_edits.jsonl"),
    `${JSON.stringify({ at: new Date().toISOString(), edit, command: `bin/ave ${args.join(" ")}` })}\n`);
  return [];
};
