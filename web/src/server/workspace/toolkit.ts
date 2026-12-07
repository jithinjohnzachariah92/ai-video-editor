/**
 * Running the `bin/ave` toolkit from the studio: the one place that writes storyboards, packages and other
 * decisions, so the studio and the agent go through the same checks.
 */
import { spawn } from "node:child_process";
import { join } from "node:path";

import { mediaHome, repoRoot } from "@/server/workspace/paths";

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

/** The toolkit's answer, or a failure to start it as an ordinary problem (the page explains, not crashes). */
export const runSafely = async (run: ToolkitRunner, args: string[], stdin?: string) => {
  try {
    return await run(args, stdin);
  } catch (error) {
    return { code: 1, stdout: "", stderr: `couldn't run the toolkit (bin/ave): ${(error as Error).message}` };
  }
};
