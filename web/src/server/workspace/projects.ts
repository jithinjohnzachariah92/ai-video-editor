/**
 * Projects as they exist on disk: storyboard + render manifests in projects/<name>/, regenerable files
 * in _working/<name>/, finished videos in export/. The filesystem is the source of truth; the studio
 * database (later phases) indexes it and adds what the filesystem can't hold (approvals, analytics).
 */
import { readdir, readFile, stat, statfs } from "node:fs/promises";
import { join } from "node:path";

import { latestRun, type RunSummary } from "@/server/events/runEvents";
import { paths, projectRunsDir, projectWorkingDir } from "@/server/workspace/paths";

export interface RenderManifestSummary {
  runId: string;
  renderedAt: string;
  resolution: string | null;
  is4k: boolean | null;
  durationSeconds: number | null;
  loudnessLufs: number | null;
  outputPath: string | null;
  techniques: Record<string, unknown>;
  chapters: Chapter[];
}

export interface Chapter {
  start: number;
  title: string;
}

/** A short proposed from a long route video (projects/<long>/shorts_proposals.json, see `ave propose-shorts`). */
export interface ShortProposal {
  id: string;
  kind: "reel" | "story";
  legs: number[];
  title: string;
  targetSeconds: number;
  reason: string;
}

export interface ProjectOverview {
  name: string;
  title: string;
  format: string | null;
  /** The long video this short was cut from (storyboard "parent"), or null. */
  parent: string | null;
  kind: "video" | "short";
  /** For a short: the proposal it was made from (storyboard "short.proposal"), or null. */
  shortProposal: string | null;
  /** The suggested idea this project was started from (storyboard "idea"), or null. */
  idea: string | null;
  /** The storyboard has a route ("legs"), so `ave propose-shorts` works on it. */
  hasRoute: boolean;
  shotCount: number;
  renders: number;
  lastRender: RenderManifestSummary | null;
  lastRun: RunSummary | null;
  workingBytes: number;
}

const readJson = async (file: string): Promise<unknown> => JSON.parse(await readFile(file, "utf8"));

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const folderSize = async (dir: string): Promise<number> => {
  let total = 0;
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) total += await folderSize(full);
    else if (entry.isFile()) total += (await stat(full)).size;
  }
  return total;
};

const toManifestSummary = (manifest: unknown): RenderManifestSummary | null => {
  if (!isRecord(manifest)) return null;
  const output = isRecord(manifest.output) ? manifest.output : {};
  return {
    runId: String(manifest.run_id ?? ""),
    renderedAt: String(manifest.rendered_at ?? ""),
    resolution: typeof output.resolution === "string" ? output.resolution : null,
    is4k: typeof output.is_4k === "boolean" ? output.is_4k : null,
    durationSeconds: typeof output.duration === "number" ? output.duration : null,
    loudnessLufs: typeof output.loudness_lufs === "number" ? output.loudness_lufs : null,
    outputPath: typeof output.path === "string" ? output.path : null,
    techniques: isRecord(manifest.techniques) ? manifest.techniques : {},
    chapters: Array.isArray(manifest.chapters)
      ? manifest.chapters.filter(isRecord).map((c) => ({ start: Number(c.start ?? 0), title: String(c.title ?? "") }))
      : [],
  };
};

export const loadProject = async (name: string): Promise<ProjectOverview | null> => {
  const dir = join(paths().projects, name);
  let storyboard: unknown;
  try {
    storyboard = await readJson(join(dir, "storyboard.json"));
  } catch {
    return null; // not a project folder
  }
  const sb = isRecord(storyboard) ? storyboard : {};
  const manifestFiles = (await readdir(join(dir, "renders")).catch(() => [] as string[]))
    .filter((n) => n.endsWith(".manifest.json"))
    .sort();
  const newest = manifestFiles.at(-1);
  const lastRender = newest ? toManifestSummary(await readJson(join(dir, "renders", newest)).catch(() => null)) : null;
  return {
    name,
    title: typeof sb.name === "string" ? sb.name : name,
    format: typeof sb.format === "string" ? sb.format : null,
    parent: typeof sb.parent === "string" ? sb.parent : null,
    kind: sb.kind === "short" || typeof sb.parent === "string" ? "short" : "video",
    hasRoute: Array.isArray(sb.legs) && sb.legs.length > 0,
    shortProposal: isRecord(sb.short) && typeof sb.short.proposal === "string" ? sb.short.proposal : null,
    idea: typeof sb.idea === "string" ? sb.idea : null,
    shotCount: Array.isArray(sb.shots) ? sb.shots.length : 0,
    renders: manifestFiles.length,
    lastRender,
    lastRun: await latestRun(projectRunsDir(name)),
    workingBytes: await folderSize(projectWorkingDir(name)),
  };
};

export const listProjects = async (): Promise<ProjectOverview[]> => {
  const names = (await readdir(paths().projects, { withFileTypes: true }).catch(() => []))
    .filter((e) => e.isDirectory() && !e.name.startsWith("_") && !e.name.startsWith("."))
    .map((e) => e.name);
  const projects = await Promise.all(names.map(loadProject));
  return projects
    .filter((p): p is ProjectOverview => p !== null)
    .sort((a, b) => (b.lastRender?.renderedAt ?? "").localeCompare(a.lastRender?.renderedAt ?? ""));
};

/** Long videos first (newest render first), each followed by its shorts; orphaned shorts stay visible. */
export const groupFamilies = (projects: ProjectOverview[]): { project: ProjectOverview; depth: 0 | 1 }[] => {
  const names = new Set(projects.map((p) => p.name));
  const childrenOf = new Map<string, ProjectOverview[]>();
  for (const p of projects) {
    if (p.parent && names.has(p.parent)) childrenOf.set(p.parent, [...(childrenOf.get(p.parent) ?? []), p]);
  }
  return projects
    .filter((p) => !p.parent || !names.has(p.parent))
    .flatMap((p) => [
      { project: p, depth: 0 as const },
      ...(childrenOf.get(p.name) ?? []).sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ project: c, depth: 1 as const })),
    ]);
};

export const loadShortProposals = async (name: string): Promise<ShortProposal[]> => {
  try {
    const data = await readJson(join(paths().projects, name, "shorts_proposals.json"));
    const list = isRecord(data) && Array.isArray(data.proposals) ? data.proposals.filter(isRecord) : [];
    return list.map((p): ShortProposal => ({
      id: String(p.id ?? ""),
      kind: p.kind === "story" ? "story" : "reel",
      legs: Array.isArray(p.legs) ? p.legs.map(Number) : [],
      title: String(p.title ?? ""),
      targetSeconds: Number(p.target_seconds ?? 0),
      reason: String(p.reason ?? ""),
    })).filter((p) => p.id);
  } catch {
    return [];
  }
};

/** Free bytes on the volume holding the media workspace, or null if it can't be read. */
export const freeDiskBytes = async (): Promise<number | null> => {
  try {
    const info = await statfs(paths().home);
    return Number(info.bavail) * Number(info.bsize);
  } catch {
    return null;
  }
};

export const formatBytes = (bytes: number): string => {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return unit < 2 ? `${Math.round(value)} ${units[unit]}` : `${value.toFixed(1)} ${units[unit]}`;
};
