/**
 * The YouTube conversation's tools: typed studio tools instead of shell commands. Each one acts on the
 * conversation's own project only, goes through the toolkit (bin/ave thumbnails / bin/ave package, which
 * own YouTube's rules), and is pre-approved because it can only touch that project's package and
 * thumbnail options. Saving after the package was approved simply needs approving again (the approval
 * is bound to the package's exact content).
 */
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";

import { validDeclared, type Traits } from "@/lib/traits";
import { saveProjectTraits } from "@/server/analytics/intelligence";
import { logger } from "@/server/logging/logger";
import { loadProject } from "@/server/workspace/projects";
import {
  problemLines, readPackage, runToolkit, savePackage, thumbnailOptions, type ToolkitRunner, type YouTubePackage,
} from "@/server/youtube/packageFiles";

export const YOUTUBE_TOOL_NAMES = ["save_package", "make_thumbnails", "choose_thumbnail"] as const;

const text = (body: string, isError = false) => ({ content: [{ type: "text" as const, text: body }], ...(isError ? { isError } : {}) });

const packageShape = {
  title: z.string().describe("At most 100 characters; the main search phrase early"),
  description: z.string().describe("May use {{chapters}} and {{link:<project>}} placeholders"),
  tags: z.array(z.string()).describe("Together at most 500 characters as YouTube counts them"),
  category: z.string().describe("YouTube category id, e.g. 19 Travel & Events, 22 People & Blogs"),
  language: z.string().describe("BCP-47 language of the title and description, e.g. en-GB"),
  audio_language: z.string().optional().describe("Spoken language, if there is speech"),
  made_for_kids: z.boolean(),
  synthetic_media: z.boolean().describe("Realistic altered or AI-generated people, places or events"),
  thumbnail: z.string().optional().describe("thumbnails/thumb_<n>.jpg from the options"),
  traits: z.record(z.string(), z.string()).optional()
    .describe("For learning what grows the channel: what the chosen thumbnail shows (thumb_subject, thumb_text, thumb_faces, thumb_style) and topic (a short reusable lowercase label)"),
};

const momentShape = z.object({
  seconds: z.number().min(0).describe("Time in the final render"),
  text: z.string().optional().describe("Short overlay text (2-4 words read best)"),
  position: z.enum(["top", "bottom"]).optional(),
});

export interface YouTubeToolDeps {
  run: ToolkitRunner;
  /** The final render the package is for: the studio decides, never the agent. */
  currentRenderId: (project: string) => Promise<string | null>;
  saveTraits: (project: string, traits: Traits) => void;
}

const defaultDeps: YouTubeToolDeps = {
  run: runToolkit,
  currentRenderId: async (project) => (await loadProject(project))?.lastRender?.runId ?? null,
  saveTraits: (project, traits) => { saveProjectTraits(project, traits); },
};

/** The tool handlers for one project, separate from the SDK wiring so they can be tested directly. */
export const youtubeToolHandlers = (project: string, deps: YouTubeToolDeps = defaultDeps) => {
  const save = async ({ traits, ...data }: Omit<YouTubePackage, "for_render"> & { traits?: Traits }) => {
    const runId = await deps.currentRenderId(project);
    if (!runId) return text("There's no final render to package yet.", true);
    const traitProblems = traits ? validDeclared(traits) : [];
    if (traitProblems.length) return text(`Not saved:\n- ${traitProblems.join("\n- ")}`, true);
    const problems = await savePackage(project, { ...data, for_render: runId } as YouTubePackage, deps.run);
    if (problems.length) return text(`Not saved:\n- ${problems.join("\n- ")}`, true);
    if (traits) deps.saveTraits(project, traits);
    logger.info(`youtube ${project}`, `package saved by the agent (thumbnail ${data.thumbnail ?? "none"})`);
    return text(`Saved package.json for render ${runId}. The creator reviews and approves it on the YouTube page.`);
  };

  return {
    save_package: save,

    make_thumbnails: async ({ moments, from_export }: { moments: z.infer<typeof momentShape>[]; from_export?: boolean }) => {
      if (moments.length === 0 || moments.length > 6) return text("Ask for 1 to 6 moments.", true);
      const before = new Set(thumbnailOptions(project));
      const args = ["thumbnails", project, ...moments.flatMap((m) => {
        const label = (m.text ?? "").replace(/:/g, " ").trim();
        return ["--at", [m.seconds, label, label && m.position ? m.position : ""].filter((part, i) => i === 0 || part).join(":")];
      }), ...(from_export ? ["--from-export"] : [])];
      const result = await deps.run(args).catch((error: Error) => ({ code: 1, stdout: "", stderr: error.message }));
      if (result.code !== 0) return text(`Thumbnails failed:\n- ${problemLines(result.stderr || result.stdout).join("\n- ")}`, true);
      const made = thumbnailOptions(project).filter((p) => !before.has(p));
      return text(`Made ${made.join(", ")} (in projects/${project}/). Look at them with Read before choosing.`);
    },

    choose_thumbnail: async ({ thumbnail }: { thumbnail: string }) => {
      const current = readPackage(project);
      if (!current) return text("There's no package yet: save one first.", true);
      if (!thumbnailOptions(project).includes(thumbnail)) {
        return text(`${thumbnail} isn't one of the options: ${thumbnailOptions(project).join(", ") || "none yet"}.`, true);
      }
      const { for_render: _ignored, ...rest } = current.data as YouTubePackage & { traits?: Traits };
      return save({ ...rest, thumbnail });
    },
  };
};

/** The YouTube chat's packaging tools for one project (served with the insight tools by studioTools.ts). */
export const youtubePackagingTools = (project: string, deps?: YouTubeToolDeps) => {
  const h = youtubeToolHandlers(project, deps);
  return [
    tool("save_package", `Validate and save the YouTube package of ${project} for its current final render.`, packageShape,
      (args) => h.save_package(args)),
    tool("make_thumbnails", `Make thumbnail options for ${project} from moments of its final render (clean frames, house font).`,
      { moments: z.array(momentShape), from_export: z.boolean().optional().describe("Use the rendered frame with its titles") },
      (args) => h.make_thumbnails(args)),
    tool("choose_thumbnail", `Set which thumbnail option the package of ${project} uses.`,
      { thumbnail: z.string().describe("thumbnails/thumb_<n>.jpg") }, (args) => h.choose_thumbnail(args)),
  ];
};
