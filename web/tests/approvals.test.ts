import { describe, expect, it } from "vitest";

import { cancelApprovals, pendingFor, requestApproval, resolveApproval, waitingSince } from "@/server/agent/approvals";

const pendingSinceOf = (id: string) => (globalThis as { __studioApprovals?: Map<string, { since: string }> }).__studioApprovals!.get(id)!.since;

describe("approvals", () => {
  it("cancelApprovals declines every open request of one conversation and leaves others alone", async () => {
    const a = requestApproval("p1:edit");
    const b = requestApproval("p1:edit");
    const other = requestApproval("p2:edit");
    expect(cancelApprovals("p1:edit", "ended")).toBe(2);
    await expect(a.decision).resolves.toEqual({ behavior: "deny", message: "ended", ended: true });
    await expect(b.decision).resolves.toEqual({ behavior: "deny", message: "ended", ended: true });
    expect(pendingFor("p1:edit")).toEqual([]);
    expect(pendingFor("p2:edit")).toEqual([other.id]);
    expect(resolveApproval("p1:edit", a.id, { behavior: "allow" })).toBe(false); // too late: already declined
    resolveApproval("p2:edit", other.id, { behavior: "allow" });
  });

  it("waitingSince is the oldest open request across a project's chats, and null when none", async () => {
    expect(waitingSince("w1")).toBeNull();
    const first = requestApproval("w1#youtube");
    await new Promise((r) => setTimeout(r, 5));
    const second = requestApproval("w1");
    expect(waitingSince("w1")).toBe(pendingSinceOf(first.id));
    expect(waitingSince("w10")).toBeNull(); // another project whose name starts the same
    cancelApprovals("w1#youtube", "done");
    expect(waitingSince("w1")).not.toBeNull();
    cancelApprovals("w1", "done");
    expect(waitingSince("w1")).toBeNull();
    void second;
  });
});
