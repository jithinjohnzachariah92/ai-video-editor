/**
 * Video ideas the agent suggested from raw footage (projects/_ideas/ideas.json, written by `ave ideas`)
 * and the footage folders the creator can ask about.
 */
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

import { paths } from "@/server/workspace/paths";
import { IDEAS_SPACE } from "@/server/workspace/projectNames";
import type { VideoIdea } from "@/lib/ideas";

export type { VideoIdea } from "@/lib/ideas";

export interface IdeaSet {
  savedAt: string;
  vision: string | null;
  ideas: VideoIdea[];
}

export interface FootageFolder {
  name: string;
  clips: number;
  bytes: number;
  scanned: boolean;
}

const VIDEO = /\.(mov|mp4|m4v|mts|avi|mkv)$/i;
const KINDS = new Set(["long", "short", "reel"]);
const FORMATS = new Set(["landscape", "vertical", "square"]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

const toIdea = (raw: Record<string, unknown>): VideoIdea | null => {
  const kind = String(raw.kind);
  const format = String(raw.format);
  if (typeof raw.id !== "string" || !KINDS.has(kind) || !FORMATS.has(format)) return null;
  return {
    id: raw.id,
    title: String(raw.title ?? raw.id),
    kind: kind as VideoIdea["kind"],
    format: format as VideoIdea["format"],
    lengthSeconds: Number(raw.length_s ?? 0),
    folder: String(raw.folder ?? ""),
    pitch: String(raw.pitch ?? ""),
    evidence: strings(raw.evidence),
    brief: String(raw.brief ?? ""),
    shorts: strings(raw.shorts),
  };
};

export const loadIdeas = async (): Promise<IdeaSet | null> => {
  try {
    const data: unknown = JSON.parse(await readFile(join(paths().projects, IDEAS_SPACE, "ideas.json"), "utf8"));
    if (!isRecord(data) || !Array.isArray(data.ideas)) return null;
    return {
      savedAt: String(data.saved_at ?? ""),
      vision: typeof data.vision === "string" ? data.vision : null,
      ideas: data.ideas.filter(isRecord).map(toIdea).filter((i): i is VideoIdea => i !== null),
    };
  } catch {
    return null;
  }
};

/** Folders directly under raw footage/ that hold video clips (top level of each folder only). */
export const listFootageFolders = async (): Promise<FootageFolder[]> => {
  const root = paths().rawFootage;
  const dirs = (await readdir(root, { withFileTypes: true }).catch(() => []))
    .filter((e) => e.isDirectory() && !e.name.startsWith("."));
  const folders = await Promise.all(dirs.map(async ({ name }) => {
    const files = (await readdir(join(root, name), { withFileTypes: true }).catch(() => []))
      .filter((e) => e.isFile() && VIDEO.test(e.name));
    const sizes = await Promise.all(files.map((f) => stat(join(root, name, f.name)).then((s) => s.size).catch(() => 0)));
    const scanned = await stat(join(paths().sharedWorking, "scans", name, "clips.json")).then(() => true, () => false);
    return { name, clips: files.length, bytes: sizes.reduce((a, b) => a + b, 0), scanned };
  }));
  return folders.filter((f) => f.clips > 0).sort((a, b) => a.name.localeCompare(b.name));
};
