/**
 * The environment and options every agent run gets.
 *
 * - API-key variables are removed so Claude Code uses the creator's claude.ai login (they outrank it).
 * - AVE_HOME points the toolkit at the media workspace.
 * - Each conversation scope (conversations.ts) gets its own profile (scopeProfile): the project chat
 *   has the toolkit pre-approved and asks for anything else; the YouTube chat has only its typed tools
 *   pre-approved and can't edit files or render at all, so its questions stay about the package.
 */
import type { McpServerConfig } from "@anthropic-ai/claude-agent-sdk";

import type { Conversation } from "@/server/agent/conversations";
import { playbookContext } from "@/server/agent/playbook";
import { YOUTUBE_TOOLS, youtubeToolServer, STUDIO_SERVER } from "@/server/agent/youtubeTools";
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

const editContext = (project: string): string => [
  `You are running inside the Creator Studio web app for the project "${project}" (the project chat).`,
  `The project's storyboard is projects/${project}/storyboard.json in the media workspace (${mediaHome()}).`,
  "The creator reads your messages in a browser and approves tool use there; keep updates short and say",
  "clearly when you are waiting for approval (style sheet, storyboard) before rendering.",
  `Render with: bin/ave render ${project}`,
  "YouTube packaging (thumbnails, title, description, tags) has its own chat on the video's YouTube page:",
  "if the creator asks for it here, say it's done there (Publish to YouTube on the projects page).",
  playbookContext(),
].join("\n");

const youtubeContext = (project: string): string => [
  `You are running inside the Creator Studio web app, in the YouTube chat of the project "${project}".`,
  "Your job here is the video's YouTube package only: thumbnail options, title, description, tags, category,",
  "languages and YouTube's two questions. Follow docs/agent/packaging_for_youtube.md and the playbook below.",
  `Read what you need from the media workspace (${mediaHome()}): projects/${project}/storyboard.json, its newest`,
  `renders/*.manifest.json (chapters), export/${project}.chapters.txt, and the playbook.`,
  "Use your studio tools: make_thumbnails (then Read the images and judge them), save_package, choose_thumbnail.",
  "They are the only way to write here. You can't edit the storyboard, other files or render: for those, tell",
  "the creator to use the project chat. The creator reviews, edits and approves the package next to this chat",
  "and uploads it (always private); you never upload.",
  playbookContext(),
].join("\n");

export const studioContext = (c: Conversation): string =>
  c.owner === IDEAS_SPACE ? ideasContext() : c.scope === "youtube" ? youtubeContext(c.owner) : editContext(c.owner);

/** File-changing tools and renders the YouTube chat must never use (Claude Code enforces these rules). */
const YOUTUBE_DENIED = [
  "Write", "Edit", "NotebookEdit",
  "Bash(bin/ave render *)", "Bash(./bin/ave render *)", "Bash(bin/ave make-short *)", "Bash(./bin/ave make-short *)",
];

export interface ScopeProfile {
  allowedTools: string[];
  disallowedTools: string[];
  mcpServers?: Record<string, McpServerConfig>;
  context: string;
}

/** Tools, limits and instructions for one conversation. */
export const scopeProfile = (c: Conversation): ScopeProfile => c.scope === "youtube"
  ? {
    allowedTools: [...YOUTUBE_TOOLS],
    disallowedTools: YOUTUBE_DENIED,
    mcpServers: { [STUDIO_SERVER]: youtubeToolServer(c.owner) },
    context: studioContext(c),
  }
  : { allowedTools: [...PRE_APPROVED_COMMANDS], disallowedTools: [], context: studioContext(c) };
