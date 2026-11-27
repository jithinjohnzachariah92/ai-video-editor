/** Set a project's purpose with the toolkit (`bin/ave mark`), so storyboard writes stay in one place. */
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";

import { assertProjectName } from "@/server/workspace/projectNames";
import { mediaHome, repoRoot } from "@/server/workspace/paths";

const run = promisify(execFile);

export const markProject = async (name: string, purpose: "video" | "test"): Promise<void> => {
  assertProjectName(name);
  await run(join(repoRoot(), "bin", "ave"), ["mark", name, purpose], {
    cwd: repoRoot(), env: { ...process.env, AVE_HOME: mediaHome() }, timeout: 30_000,
  });
};
