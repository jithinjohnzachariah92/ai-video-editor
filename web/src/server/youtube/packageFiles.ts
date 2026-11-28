/**
 * A project's YouTube package (projects/<name>/package.json) as the studio sees it. The rules (limits,
 * placeholders, the final upload metadata) live in the toolkit (ave/youtube/package.py); the studio
 * saves edits and builds the upload body through `bin/ave package`, so there is one source of truth.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { mediaHome, paths, repoRoot } from "@/server/workspace/paths";
import { assertProjectName } from "@/server/workspace/projectNames";

export interface YouTubePackage {
  title: string;
  description: string;
  tags: string[];
  category: string;
  language: string;
  audio_language?: string;
  made_for_kids: boolean;
  synthetic_media: boolean;
  thumbnail?: string | null;
  for_render: string;
  [key: string]: unknown;
}

export interface FinalMetadata {
  snippet: Record<string, unknown>;
  status: Record<string, unknown>;
  thumbnail: string | null;
  for_render: string;
}

export type ToolkitRunner = (args: string[], stdin?: string) => Promise<{ code: number; stdout: string; stderr: string }>;

export const runToolkit: ToolkitRunner = (args, stdin) => new Promise((resolve, reject) => {
  const child = spawn(join(repoRoot(), "bin", "ave"), args, { cwd: repoRoot(), env: { ...process.env, AVE_HOME: mediaHome() } });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (d) => { stdout += String(d); });
  child.stderr.on("data", (d) => { stderr += String(d); });
  child.on("error", reject);
  child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  child.stdin.end(stdin ?? "");
});

/** "- reason" lines from a toolkit error message. */
export const problemLines = (text: string): string[] => {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const bullets = lines.filter((l) => l.startsWith("- ")).map((l) => l.slice(2));
  return bullets.length ? bullets : lines.slice(-1);
};

export const projectDir = (project: string): string => join(paths().projects, assertProjectName(project));

/** The package and a hash of its exact content (the package approval is bound to it), or null. */
export const readPackage = (project: string): { data: YouTubePackage; hash: string } | null => {
  try {
    const text = readFileSync(join(projectDir(project), "package.json"), "utf8");
    return { data: JSON.parse(text) as YouTubePackage, hash: createHash("sha256").update(text).digest("hex").slice(0, 16) };
  } catch {
    return null;
  }
};

/** Thumbnail options (thumbnails/*.jpg|png), newest number last. */
export const thumbnailOptions = (project: string): string[] => {
  try {
    return readdirSync(join(projectDir(project), "thumbnails"))
      .filter((n) => /\.(jpe?g|png)$/i.test(n))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .map((n) => `thumbnails/${n}`);
  } catch {
    return [];
  }
};

/** Save an edited package; the toolkit validates it. Returns the problems, empty when saved. */
/** The toolkit's answer, or a failure to start it as an ordinary problem (the page explains, not crashes). */
const safely = async (run: ToolkitRunner, args: string[], stdin?: string) => {
  try {
    return await run(args, stdin);
  } catch (error) {
    return { code: 1, stdout: "", stderr: `couldn't run the toolkit (bin/ave): ${(error as Error).message}` };
  }
};

export const savePackage = async (project: string, data: YouTubePackage, run: ToolkitRunner = runToolkit): Promise<string[]> => {
  const result = await safely(run, ["package", project, "--file", "-"], JSON.stringify(data));
  return result.code === 0 ? [] : problemLines(result.stderr || result.stdout);
};

/** The exact upload body, or why it can't be built yet (missing links, YouTube limits...). */
export const finalMetadata = async (project: string, links: Record<string, string>, run: ToolkitRunner = runToolkit):
  Promise<{ ok: true; metadata: FinalMetadata } | { ok: false; problems: string[] }> => {
  const result = await safely(run, ["package", project, "--final", "--links", JSON.stringify(links)]);
  if (result.code !== 0) return { ok: false, problems: problemLines(result.stderr || result.stdout) };
  return { ok: true, metadata: JSON.parse(result.stdout.trim().split("\n").pop() ?? "{}") as FinalMetadata };
};
