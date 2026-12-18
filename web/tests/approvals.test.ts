import { describe, expect, it } from "vitest";

import { cancelApprovals, pendingFor, requestApproval, resolveApproval } from "@/server/agent/approvals";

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
});
