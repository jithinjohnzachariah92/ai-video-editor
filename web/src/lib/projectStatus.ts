/**
 * The one status a project shows everywhere (Content list, video header, filters): what it needs and
 * from whom, decided from recorded facts in a fixed order of precedence, so no two places disagree.
 *
 *   answer    a chat is waiting for the creator's answer (a permission request)         needs you
 *   failed    the newest final render failed after the last good one                    needs you
 *   working   a final render is running, or the agent is working on the project
 *   review    a checked 4K render waits for the creator's approval                       needs you
 *   publish   approved for YouTube, not uploaded yet                                    needs you
 *   youtube   on YouTube: public, unlisted, scheduled or private, as read back from YouTube
 *   edited    rendered, but it can't be approved: edited since, not 4K, or not checked yet
 *   draft     no final render yet (or rendered before render records)
 *   test      a scratch or trial project
 *
 * `since` is when the status began, where it is known, so the list can say how long something has waited.
 * Pure, so the server, the pages and the tests agree. The publishing stage itself stays in projectStage.ts.
 */
import type { StageResult } from "@/lib/projectStage";
import type { Visibility } from "@/lib/youtubeVisibility";

export type StatusKey = "answer" | "failed" | "working" | "review" | "publish" | "youtube" | "edited" | "draft" | "test";
export type StatusTone = "attention" | "fail" | "busy" | "done" | "plain";

export interface ProjectStatus {
  key: StatusKey;
  label: string;
  tone: StatusTone;
  needsYou: boolean;
  /** When this status began (ISO), when known. */
  since: string | null;
  /** A note for a tooltip, e.g. how fresh a YouTube status is. */
  note?: string | null;
}

export interface StatusInput {
  stage: StageResult;
  /** A chat of the project waits for the creator's answer, since when (earliest request). */
  waitingSince: string | null;
  /** The agent is working in one of the project's chats now. */
  agentBusy: boolean;
  /** The newest final render failed, when (only when it is newer than the last good render). */
  renderFailedAt: string | null;
  renderedAt: string | null;
  /** When the creator approved the current render for YouTube. */
  approvedAt: string | null;
  /** Who can see it on YouTube, from the last sync (lib/youtubeVisibility.ts); null when not on YouTube. */
  youtube: Visibility | null;
}

/** Display order: what needs the creator first, then what's moving, then the rest. */
export const STATUS_ORDER: StatusKey[] = ["answer", "failed", "review", "publish", "working", "edited", "draft", "youtube", "test"];

/** A recorded time, or null for a missing, empty or unreadable one (older manifests may lack a time). */
const timeOrNull = (iso: string | null): string | null => (iso && !Number.isNaN(Date.parse(iso)) ? iso : null);

export const projectStatus = (input: StatusInput): ProjectStatus => {
  const { stage } = input;
  // an agent blocked on the creator matters even in a test project
  if (input.waitingSince !== null) {
    return { key: "answer", label: "Needs your answer", tone: "attention", needsYou: true, since: timeOrNull(input.waitingSince) };
  }
  if (stage.stage === "test") return { key: "test", label: "Test", tone: "plain", needsYou: false, since: null };
  if (input.renderFailedAt !== null && stage.stage !== "rendering") {
    return { key: "failed", label: "Render failed", tone: "fail", needsYou: true, since: input.renderFailedAt };
  }
  if (stage.stage === "rendering") return { key: "working", label: "Rendering", tone: "busy", needsYou: false, since: null };
  if (input.agentBusy) return { key: "working", label: "Agent working", tone: "busy", needsYou: false, since: null };
  switch (stage.stage) {
    case "rendered":
      return stage.canApprove
        ? { key: "review", label: "Ready for your review", tone: "attention", needsYou: true, since: timeOrNull(input.renderedAt) }
        : { key: "edited", label: notApprovableLabel(stage), tone: "plain", needsYou: false, since: null };
    case "ready": return { key: "publish", label: "Ready to publish", tone: "attention", needsYou: true, since: timeOrNull(input.approvedAt) };
    case "uploaded": {
      const seen = input.youtube;
      const tone: StatusTone = seen?.key === "scheduled" ? "busy" : seen?.key === "private" ? "plain" : "done";
      return { key: "youtube", label: seen?.label ?? "On YouTube", tone, needsYou: false, since: null, note: seen?.asOf ?? null };
    }
    case "legacy": return { key: "draft", label: "Rendered before records", tone: "plain", needsYou: false, since: null };
    default: return { key: "draft", label: "Draft", tone: "plain", needsYou: false, since: null };
  }
};

const notApprovableLabel = (stage: StageResult): string =>
  stage.notes.includes("edited_since_render") ? "Edited since render"
    : stage.notes.includes("not_4k") ? "Render isn't 4K"
      : "Render not checked";

const timeOf = (since: string | null): number => (since ? Date.parse(since) : Number.NaN);

/**
 * List order: everything that needs the creator first, the longest waiting first whatever it is (a status
 * with no known start goes last among them); then the rest by STATUS_ORDER. Times are compared as times,
 * never as strings. Ties keep the caller's order (Array.prototype.sort is stable).
 */
export const compareStatus = (a: ProjectStatus, b: ProjectStatus): number => {
  if (a.needsYou !== b.needsYou) return a.needsYou ? -1 : 1;
  if (a.needsYou) {
    const ta = timeOf(a.since);
    const tb = timeOf(b.since);
    const known = Number(!Number.isNaN(tb)) - Number(!Number.isNaN(ta));
    if (known !== 0) return known;
    if (!Number.isNaN(ta) && ta !== tb) return ta - tb;
  }
  return STATUS_ORDER.indexOf(a.key) - STATUS_ORDER.indexOf(b.key);
};

/** "waiting 3 h", "waiting 17 d": how long a status that needs the creator has been waiting. */
export const waitingFor = (since: string | null, now = Date.now()): string | null => {
  if (!since) return null;
  const minutes = Math.max(0, Math.round((now - Date.parse(since)) / 60_000));
  if (Number.isNaN(minutes)) return null;
  if (minutes < 60) return `waiting ${Math.max(1, minutes)} min`;
  if (minutes < 24 * 60) return `waiting ${Math.round(minutes / 60)} h`;
  return `waiting ${Math.round(minutes / 1440)} d`;
};
