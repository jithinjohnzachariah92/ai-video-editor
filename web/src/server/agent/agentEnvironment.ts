/**
 * The environment and options every agent run gets.
 *
 * - API-key variables are removed so Claude Code uses the creator's claude.ai login (they outrank it).
 * - AVE_HOME points the toolkit at the media workspace.
 * - Reads, searches and the ave toolkit are pre-approved; anything else (file edits, other commands,
 *   web access) asks in the UI.
 */
import { playbookContext } from "@/server/agent/playbook";
import { mediaHome } from "@/server/workspace/paths";
import { IDEAS_SPACE } from "@/server/workspace/projectNames";

const REMOVED = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"] as const;

export const agentEnv = (base: NodeJS.ProcessEnv = process.env): Record<string, string | undefined> => {
  const env: Record<string, string | undefined> = { ...base, AVE_HOME: mediaHome() };
  for (const key of REMOVED) delete env[key];
  return env;
};

/** Read-only tools: allowed inside canUseTool (as bare allowedTools entries they would bypass it entirely). */
export const READ_ONLY_TOOLS: ReadonlySet<string> = new Set(["Read", "Glob", "Grep"]);

/** Toolkit commands: Claude Code matches these rules itself (including compound-command safety). */
export const PRE_APPROVED_COMMANDS = ["Bash(bin/ave *)", "Bash(./bin/ave *)"] as const;

/** Extra system-prompt context: the agent is driven from the studio, not a terminal. */
const ideasContext = (): string => [
  "You are running inside the Creator Studio web app, in the Ideas space: there is no project yet.",
  "The creator wants to know which videos their raw footage could become, then choose. Follow",
  "docs/agent/ideas_from_footage.md: look at the footage, save 3-6 grounded ideas with `bin/ave ideas`,",
  "summarise them, and wait. Don't create projects or render here; the creator starts an idea from its card.",
  `Media workspace: ${mediaHome()}`,
  playbookContext(),
].join("\n");

export const studioContext = (project: string): string => project === IDEAS_SPACE ? ideasContext() : [
  `You are running inside the Creator Studio web app for the project "${project}".`,
  `The project's storyboard is projects/${project}/storyboard.json in the media workspace (${mediaHome()}).`,
  "The creator reads your messages in a browser and approves tool use there; keep updates short and say",
  "clearly when you are waiting for approval (style sheet, storyboard) before rendering.",
  `Render with: bin/ave render ${project}`,
  playbookContext(),
].join("\n");
