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
import { preApprovedStudioToolIds, STUDIO_SERVER, studioToolServer } from "@/server/agent/studioTools";
import { mediaHome } from "@/server/workspace/paths";
import { IDEAS_SPACE, PLATFORM_SPACE } from "@/server/workspace/projectNames";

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
  ...intelligenceContext("video ideas"),
  "You can also describe the channel's past thumbnails (past_thumbnails, then Read the images and declare_traits with",
  "youtube_id), and tag past videos with a topic, so the growth findings cover the whole channel.",
  playbookContext(),
].join("\n");

const intelligenceContext = (what: string): string[] => [
  "The goal of every choice is channel growth: videos that beat the channel's usual, turn viewers into subscribers",
  "and get recommended by YouTube (not raw views, which change with the channel's age).",
  `Before proposing ${what}, call growth_brief first (what the channel's breakouts share, the growth findings, recent`,
  "niche outliers), then dig in as needed: channel_insights (every video's numbers and traits), video_report",
  "(a video's retention drops by shot, its hook, CTR, search terms) and, for new angles, niche_research (what beats",
  "its channel's size on YouTube now). Also follow docs/agent/youtube_principles.md (YouTube's own guidance, sourced),",
  "including its growth section: Shorts linked to a long video (related video), end screens, series and playlists.",
  "If growth_brief lists a running experiment for this kind of video, apply its treatment unless the creator says",
  "otherwise, and say so. To test a finding marked worth testing, propose it with start_experiment (the creator",
  "approves it in this chat); never call an untested finding a rule.",
  "Say which finding or principle each choice follows, with its confidence; an anecdotal finding is a hint to test,",
  "not a rule, and when the data and the playbook disagree, say so and let the creator choose.",
];

const editContext = (project: string): string => [
  `You are running inside the Creator Studio web app for the project "${project}" (the project chat).`,
  `The project's storyboard is projects/${project}/storyboard.json in the media workspace (${mediaHome()}).`,
  `Read and change it with bin/ave storyboard ${project} show|set|move|remove|insert, and look at footage or renders`,
  `with bin/ave frames (e.g. bin/ave frames ${project} --shots 4,7): both are pre-approved, so the creator isn't`,
  "asked to approve each step. Avoid improvised Python or ffmpeg for these (docs/agent/toolkit_commands.md).",
  `The creator also edits the storyboard by hand in the studio (logged in projects/${project}/hand_edits.jsonl): always`,
  "read the current storyboard (bin/ave storyboard show) before changing it, keep their edits, and when they make the",
  "same kind of edit twice, propose it as a playbook rule (docs/agent/creator_playbook.md).",
  "The creator reads your messages in a browser and approves tool use there; keep updates short and say",
  "clearly when you are waiting for approval (style sheet, storyboard) before rendering.",
  `Render with: bin/ave render ${project}`,
  "YouTube packaging (thumbnails, title, description, tags) has its own chat on the video's YouTube page:",
  "if the creator asks for it here, say it's done there (Publish to YouTube on the projects page).",
  ...intelligenceContext("a storyboard, an edit, shorts or music"),
  "For a short, a trending sound is often best: it can only be added in the YouTube app, so pick one (trending_music",
  "plus web research for Shorts trends and the song's BPM), record it with save_sound_plan, cut to its tempo",
  "(bin/ave tempo <short> --bpm N), and render the version without music (bin/ave render <short> --for-app).",
  "Never download a song or edit it into the video. Studio-composed or licensed music stays the fallback (record it",
  "with declare_traits music_source); those shorts upload from the studio as usual.",
  playbookContext(),
].join("\n");

const youtubeContext = (project: string): string => [
  `You are running inside the Creator Studio web app, in the YouTube chat of the project "${project}".`,
  "Your job here is the video's YouTube package only: thumbnail options, title, description, tags, category,",
  "languages and YouTube's two questions. Follow docs/agent/packaging_for_youtube.md and the playbook below.",
  `Read what you need from the media workspace (${mediaHome()}): projects/${project}/storyboard.json, its newest`,
  `renders/*.manifest.json (chapters), export/${project}.chapters.txt, and the playbook.`,
  "Use your studio tools: make_thumbnails (then Read the images and judge them), save_package, choose_thumbnail,",
  "and the intelligence tools below.",
  "They are the only way to write here. You can't edit the storyboard, other files or render: for those, tell",
  "the creator to use the project chat. The creator reviews, edits and approves the package next to this chat",
  "and uploads it (always private); you never upload.",
  ...intelligenceContext("thumbnails, a title or a description"),
  "Before you write a title or description, call creator_edits: what the creator changed on YouTube after approving earlier",
  "packages is how they really want them written. Follow it, and when a change repeats, propose it for the playbook.",
  "Write 3-5 candidate titles and run check_titles on them before choosing; say which findings and rewrites decided it.",
  "When you save the package, pass the chosen thumbnail's traits (thumb_subject, thumb_text, thumb_faces, thumb_style)",
  "and a topic (a short reusable label, the same wording as earlier videos on that topic), so the studio learns what grows the channel.",
  "Most past videos' thumbnails aren't described yet: when the creator has a moment, use past_thumbnails, Read the images",
  "and record what each shows with declare_traits (youtube_id), so the thumbnail findings cover the whole channel.",
  playbookContext(),
].join("\n");

const platformContext = (): string => [
  "You are running inside the Creator Studio web app, in the Platform chat: the creator reviews here how well the studio",
  "itself is working - videos finished and published, growth from them, reliability, AI usage - and what to try next.",
  "Read the figures with platform_report (a period, optionally compared with the one before, or one project). Every",
  "figure says whether it was measured, calculated or is unavailable, with its sample size: quote figures with their n,",
  "never round an unavailable one into a guess, and say plainly when a sample is too small to conclude anything.",
  "To explain a figure, go to its records: platform_report with a project, video_report for one video, channel_insights",
  "for the channel. Propose improvements as concrete, testable changes (a toolkit check, a workflow step, a session habit",
  "that saves tokens), each tied to the figure it should move. Growth ideas become experiments only through",
  "start_experiment, which the creator approves here; never call an untested finding a rule.",
  `You can read the media workspace (${mediaHome()}) and the repository's docs/bugs.md (open toolkit bugs) for causes;`,
  "you don't edit storyboards, render or upload here. For a fix in a project, tell the creator which project chat to use.",
  playbookContext(),
].join("\n");

export const studioContext = (c: Conversation): string =>
  c.owner === IDEAS_SPACE ? ideasContext() : c.owner === PLATFORM_SPACE ? platformContext()
    : c.scope === "youtube" ? youtubeContext(c.owner) : editContext(c.owner);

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

/** Tools, limits and instructions for one conversation (the Ideas space reads the intelligence too). */
export const scopeProfile = (c: Conversation): ScopeProfile => {
  const studio = { mcpServers: { [STUDIO_SERVER]: studioToolServer(c) } };
  return c.scope === "youtube"
    ? { allowedTools: preApprovedStudioToolIds(c), disallowedTools: YOUTUBE_DENIED, ...studio, context: studioContext(c) }
    : { allowedTools: [...PRE_APPROVED_COMMANDS, ...preApprovedStudioToolIds(c)], disallowedTools: [], ...studio, context: studioContext(c) };
};
