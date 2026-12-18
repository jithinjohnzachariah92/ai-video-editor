/**
 * The suggestion chips under a chat, chosen from where the video stands, so the studio never offers a step
 * that's already done ("Approve storyboard" after the render, "Prepare the package" after upload).
 * Pure, so the pages and the tests agree.
 */
import type { StageResult } from "@/lib/projectStage";

export interface QuickReply {
  label: string;
  text: string;
  /** Put the text in the message box to finish, instead of sending it. */
  fill?: boolean;
}

const NEXT: QuickReply = { label: "What's next?", text: "What are you waiting for from me, and what's the next step?" };
const SHOW: QuickReply = { label: "Show the storyboard", text: "Show me the current storyboard as a table." };
const APPROVE_STORYBOARD: QuickReply = { label: "Approve storyboard", text: "Approved. Go ahead and render." };
const CHANGES: QuickReply = { label: "Request changes", text: "Changes to the render: ", fill: true };
const RENDER_AGAIN: QuickReply = { label: "Render again", text: "The storyboard changed since the last render: check it, then render the final again." };

/** The project (editor) chat. `hasStoryboard`: the storyboard has shots, so there is something to approve. */
export const editQuickReplies = ({ stage, notes }: Pick<StageResult, "stage" | "notes">, hasStoryboard: boolean): QuickReply[] => {
  switch (stage) {
    case "draft":
    case "legacy":
      return hasStoryboard ? [APPROVE_STORYBOARD, SHOW, NEXT] : [NEXT];
    case "rendering":
      return [NEXT];
    case "rendered":
      return notes.includes("edited_since_render") ? [RENDER_AGAIN, SHOW, NEXT] : [CHANGES, SHOW, NEXT];
    case "ready":
    case "uploaded":
      return [CHANGES, NEXT];
    default: // test
      return hasStoryboard ? [APPROVE_STORYBOARD, SHOW, NEXT] : [NEXT];
  }
};

const PREPARE: QuickReply = {
  label: "Prepare the package",
  text: "Prepare the YouTube package: thumbnail options, then the title, description, tags and the rest. Tell me what you chose and why.",
};
const THUMBNAILS: QuickReply = {
  label: "More thumbnail options",
  text: "Make three more thumbnail options from different moments, then tell me which you'd pick and why.",
};
const TITLE: QuickReply = { label: "Improve the title", text: "Suggest three alternative titles, with what each is optimised for, before changing anything." };

/** The YouTube chat: preparing a package is only offered before there is one. */
export const youTubeQuickReplies = (hasPackage: boolean): QuickReply[] =>
  hasPackage ? [THUMBNAILS, TITLE, NEXT] : [PREPARE, THUMBNAILS, TITLE];
