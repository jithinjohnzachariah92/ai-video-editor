/**
 * Create a project with the toolkit (`bin/ave new <name> --format <f>`), so the storyboard template
 * stays defined in one place (ave/commands/new_project.py).
 */
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";

import { assertProjectName } from "@/server/workspace/projectNames";
import { mediaHome, repoRoot } from "@/server/workspace/paths";

const run = promisify(execFile);

export const FORMATS = ["vertical", "landscape", "square"] as const;
export type VideoFormat = (typeof FORMATS)[number];

export class ProjectExists extends Error {}

/**
 * `idea`: id of the suggested idea it starts from (recorded in the storyboard, see `ave new --idea`).
 * `footage`: the raw footage folders the project uses, by their exact names (`ave new --footage`); the caller
 * checks they are real folders, and the toolkit checks again. Values go as `--opt=value`, so a name that
 * starts with "-" is still read as a value.
 */
export const createProject = async (name: string, format: VideoFormat, idea?: string, footage: string[] = []): Promise<void> => {
  assertProjectName(name);
  if (!FORMATS.includes(format)) throw new Error(`format must be one of ${FORMATS.join(", ")}`);
  if (idea !== undefined) assertProjectName(idea); // idea ids follow the project-name rules
  try {
    await run(join(repoRoot(), "bin", "ave"), ["new", name, `--format=${format}`, ...(idea ? [`--idea=${idea}`] : []), ...footage.map((f) => `--footage=${f}`)], {
      cwd: repoRoot(),
      env: { ...process.env, AVE_HOME: mediaHome() },
      timeout: 30_000,
    });
  } catch (error) {
    const stderr = String((error as { stderr?: string }).stderr ?? "");
    if (stderr.includes("exists:")) throw new ProjectExists(`A project called "${name}" already exists.`);
    throw new Error(stderr.trim().split("\n").pop() || (error as Error).message);
  }
};
