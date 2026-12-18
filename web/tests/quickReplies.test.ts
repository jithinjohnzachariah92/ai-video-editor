import { describe, expect, it } from "vitest";

import type { StageResult } from "@/lib/projectStage";
import { editQuickReplies, youTubeQuickReplies } from "@/lib/quickReplies";

const at = (stage: StageResult["stage"], notes: StageResult["notes"] = []) => ({ stage, notes });

const labels = (replies: { label: string }[]) => replies.map((r) => r.label);

describe("quick replies", () => {
  it("offer approving the storyboard only before a render, and only when there is one", () => {
    expect(labels(editQuickReplies(at("draft"), true))).toContain("Approve storyboard");
    expect(labels(editQuickReplies(at("draft"), false))).not.toContain("Approve storyboard");
    for (const stage of ["rendering", "rendered", "ready", "uploaded"] as const) {
      expect(labels(editQuickReplies(at(stage), true))).not.toContain("Approve storyboard");
    }
  });

  it("offer requesting changes to a render, filled in the box rather than sent", () => {
    const change = editQuickReplies(at("rendered"), true).find((r) => r.label === "Request changes");
    expect(change?.fill).toBe(true);
  });

  it("offer rendering again when the storyboard changed after the render", () => {
    expect(labels(editQuickReplies(at("rendered", ["edited_since_render"]), true))[0]).toBe("Render again");
    expect(labels(editQuickReplies(at("rendered", ["edited_since_render"]), true))).not.toContain("Request changes");
  });

  it("treat legacy and test projects like drafts", () => {
    expect(labels(editQuickReplies(at("legacy"), true))).toContain("Approve storyboard");
    expect(labels(editQuickReplies(at("test"), false))).toEqual(["What's next?"]);
  });

  it("offer preparing the YouTube package only before there is one", () => {
    expect(labels(youTubeQuickReplies(false))[0]).toBe("Prepare the package");
    expect(labels(youTubeQuickReplies(true))).not.toContain("Prepare the package");
  });
});
