/**
 * Projects as they exist on disk: storyboard + render manifests in projects/<name>/, regenerable files
 * in _working/<name>/, finished videos in export/. The filesystem is the source of truth; the studio
 * database (later phases) indexes it and adds what the filesystem can't hold (approvals, analytics).
 */
import { readdir, readFile, stat } from "node:fs/promises";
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
}

export interface ProjectOverview {
  name: string;
  title: string;
  format: string | null;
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
