import { describe, expect, it } from "vitest";

import type { StageResult } from "@/lib/projectStage";
import { compareStatus, projectStatus, STATUS_ORDER, waitingFor, type ProjectStatus, type StatusInput } from "@/lib/projectStatus";

const stage = (s: StageResult["stage"], extra: Partial<StageResult> = {}): StageResult => ({ stage: s, notes: [], canApprove: false, ...extra });
const base: StatusInput = { stage: stage("draft"), waitingSince: null, agentBusy: false, renderFailedAt: null, renderedAt: null, approvedAt: null, youtube: null };
const at = "2026-12-01T10:00:00Z";

describe("project status", () => {
  it("a chat waiting for the creator wins over everything, even in a test project", () => {
    const s = projectStatus({ ...base, stage: stage("rendered", { canApprove: true }), waitingSince: at, agentBusy: true, renderFailedAt: at });
    expect(s).toMatchObject({ key: "answer", needsYou: true, since: at });
    expect(projectStatus({ ...base, stage: stage("test"), waitingSince: at }).key).toBe("answer");
    expect(projectStatus({ ...base, stage: stage("test") }).key).toBe("test");
  });

  it("the case from the review: waiting on a permission while a render had failed shows ONE status", () => {
    const s = projectStatus({ ...base, stage: stage("draft"), waitingSince: at, agentBusy: true, renderFailedAt: "2026-12-18T00:54:08Z" });
    expect(s.label).toBe("Needs your answer");
  });

  it("a failed render needs the creator, until a new render is running", () => {
    expect(projectStatus({ ...base, renderFailedAt: at })).toMatchObject({ key: "failed", needsYou: true, tone: "fail" });
    expect(projectStatus({ ...base, stage: stage("rendering"), renderFailedAt: at })).toMatchObject({ key: "working", label: "Rendering" });
  });

  it("the agent working comes before review and publish, which need the creator", () => {
    expect(projectStatus({ ...base, stage: stage("rendered", { canApprove: true }), agentBusy: true }).key).toBe("working");
    expect(projectStatus({ ...base, stage: stage("rendered", { canApprove: true }), renderedAt: at }))
      .toMatchObject({ key: "review", needsYou: true, since: at });
    expect(projectStatus({ ...base, stage: stage("ready"), renderedAt: "2026-11-01T00:00:00Z", approvedAt: at }))
      .toMatchObject({ key: "publish", needsYou: true, since: at }); // waiting since the approval, not the render
  });

  it("a render that can't be approved says why and doesn't ask the creator", () => {
    expect(projectStatus({ ...base, stage: stage("rendered", { notes: ["edited_since_render"] }) }))
      .toMatchObject({ key: "edited", label: "Edited since render", needsYou: false });
    expect(projectStatus({ ...base, stage: stage("rendered", { notes: ["not_4k"] }) }).label).toBe("Render isn't 4K");
    expect(projectStatus({ ...base, stage: stage("rendered") }).label).toBe("Render not checked"); // is4k unknown
  });

  it("covers every stage, and every key has a place in the order", () => {
    for (const s of ["test", "draft", "legacy", "rendering", "rendered", "ready", "uploaded"] as const) {
      expect(STATUS_ORDER).toContain(projectStatus({ ...base, stage: stage(s) }).key);
    }
  });

  it("shows who can see an uploaded video, as YouTube says, never a hard-coded 'private'", () => {
    const uploaded = { ...base, stage: stage("uploaded") };
    expect(projectStatus({ ...uploaded, youtube: { key: "public", label: "Public on YouTube", asOf: "as of the sync on 18 Dec, 11:00" } }))
      .toMatchObject({ key: "youtube", label: "Public on YouTube", tone: "done", needsYou: false, note: "as of the sync on 18 Dec, 11:00" });
    expect(projectStatus({ ...uploaded, youtube: { key: "scheduled", label: "Scheduled for 20 Dec, 18:00", asOf: null } }).tone).toBe("busy");
    expect(projectStatus({ ...uploaded, youtube: { key: "private", label: "Private on YouTube", asOf: null } }).tone).toBe("plain");
    expect(projectStatus(uploaded).label).toBe("On YouTube"); // not synced yet: no claim either way
  });

  it("treats a missing or empty time as unknown, not as the oldest", () => {
    expect(projectStatus({ ...base, stage: stage("rendered", { canApprove: true }), renderedAt: "" }).since).toBeNull();
  });

  it("lists what needs the creator first, longest waiting first whatever it is, unknown starts last", () => {
    const s = (key: ProjectStatus["key"], needsYou: boolean, since: string | null): ProjectStatus => ({ key, label: key, tone: "plain", needsYou, since });
    const rows = [
      s("draft", false, null),
      s("review", true, "2026-12-18T09:00:00.500Z"),
      s("publish", true, "2026-12-01T10:00:00Z"),   // waited longest, though publish ranks after review
      s("answer", true, null),
      s("working", false, null),
      s("failed", true, "2026-12-18T09:00:00Z"),
    ];
    expect([...rows].sort(compareStatus).map((r) => r.key)).toEqual(["publish", "failed", "review", "answer", "working", "draft"]);
  });

  it("says how long something has waited", () => {
    const now = Date.parse("2026-12-18T10:00:00Z");
    expect(waitingFor("2026-12-18T09:30:00Z", now)).toBe("waiting 30 min");
    expect(waitingFor("2026-12-18T01:30:00Z", now)).toBe("waiting 9 h");
    expect(waitingFor("2026-12-16T12:00:00Z", now)).toBe("waiting 2 d"); // never "waiting 46 h"
    expect(waitingFor("2026-12-01T10:00:00Z", now)).toBe("waiting 17 d");
    expect(waitingFor(null, now)).toBeNull();
    expect(waitingFor("not a date", now)).toBeNull();
  });
});
