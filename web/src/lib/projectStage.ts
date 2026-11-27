/**
 * Where a project stands on its way to YouTube, from recorded facts only (never from its name):
 * the storyboard's "purpose", its final render manifests, the latest run, and the creator's
 * publish approval. Pure, so the landing page, the project page and tests agree.
 *
 *   test       a scratch or trial project (storyboard "purpose": "test")
 *   draft      no final render yet
 *   legacy     an export exists from before render records; re-render to approve it
 *   rendering  a final render is running
 *   rendered   a final 4K render exists, waiting for the creator's approval
 *   ready      the creator approved this exact render for YouTube, and nothing changed since
 *
 * Archived projects keep their stage; the page lists them separately.
 */
export type Stage = "test" | "draft" | "legacy" | "rendering" | "rendered" | "ready";

export interface StageInput {
  purpose: "video" | "test";
  /** Newest final render (manifest), if any. */
  lastRender: { runId: string; renderedAt: string; is4k: boolean | null } | null;
  /** Newest run of any kind is a final render still running. */
  renderingNow: boolean;
  /** The run id the creator approved for publishing, if any. */
  approvedRunId: string | null;
  /** When the storyboard was last written (ISO), to tell edits made after the render. */
  storyboardChangedAt: string | null;
  hasLegacyExport: boolean;
}

export interface StageResult {
  stage: Stage;
  /** Things the creator should know about this stage. */
  notes: ("edited_since_render" | "approval_outdated" | "not_4k")[];
  /** A final, checked 4K render that the creator can approve now. */
  canApprove: boolean;
}

export const projectStage = (input: StageInput): StageResult => {
  if (input.purpose === "test") return { stage: "test", notes: [], canApprove: false };
  if (input.renderingNow) return { stage: "rendering", notes: [], canApprove: false };
  const render = input.lastRender;
  if (!render) return { stage: input.hasLegacyExport ? "legacy" : "draft", notes: [], canApprove: false };
  const notes: StageResult["notes"] = [];
  const edited = input.storyboardChangedAt !== null && Date.parse(input.storyboardChangedAt) > Date.parse(render.renderedAt);
  if (edited) notes.push("edited_since_render");
  if (render.is4k === false) notes.push("not_4k");
  if (input.approvedRunId && input.approvedRunId !== render.runId) notes.push("approval_outdated");
  const approvedThis = input.approvedRunId === render.runId;
  if (approvedThis && !edited) return { stage: "ready", notes, canApprove: false };
  return { stage: "rendered", notes, canApprove: render.is4k === true && !edited };
};

export const STAGE_LABELS: Record<Stage, string> = {
  test: "test", draft: "draft", legacy: "rendered before records", rendering: "rendering",
  rendered: "awaiting your approval", ready: "ready to publish",
};
