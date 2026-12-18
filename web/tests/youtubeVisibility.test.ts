import { describe, expect, it } from "vitest";

import { youTubeVisibility } from "@/lib/youtubeVisibility";

const now = Date.parse("2026-12-18T12:00:00Z");
const synced = "2026-12-18T11:00:00Z";

describe("YouTube visibility", () => {
  it("reads what YouTube says, not what the upload was", () => {
    expect(youTubeVisibility({ privacy: "public", publishAt: null, syncedAt: synced }, now)).toMatchObject({ key: "public", label: "Public on YouTube" });
    expect(youTubeVisibility({ privacy: "unlisted", publishAt: null, syncedAt: synced }, now).key).toBe("unlisted");
    expect(youTubeVisibility({ privacy: "private", publishAt: null, syncedAt: synced }, now).key).toBe("private");
  });

  it("is scheduled while a private video's publish time is ahead, and public once it has passed", () => {
    const scheduled = youTubeVisibility({ privacy: "private", publishAt: "2026-12-20T18:00:00Z", syncedAt: synced }, now);
    expect(scheduled.key).toBe("scheduled");
    expect(scheduled.label).toMatch(/^Scheduled for 20 Dec/); // vitest runs in UTC (vitest.config.mts)
    const due = youTubeVisibility({ privacy: "private", publishAt: "2026-12-18T09:00:00Z", syncedAt: "2026-12-18T08:00:00Z" }, now);
    expect(due).toMatchObject({ key: "public", label: "Public on YouTube" });
    expect(due.asOf).toMatch(/went public as scheduled/);
    // but a sync after the scheduled time that still saw it private is believed
    expect(youTubeVisibility({ privacy: "private", publishAt: "2026-12-18T09:00:00Z", syncedAt: "2026-12-18T10:00:00Z" }, now).key).toBe("private");
  });

  it("says how fresh it is, and admits when it doesn't know", () => {
    expect(youTubeVisibility({ privacy: "public", publishAt: null, syncedAt: synced }, now).asOf).toMatch(/^as of the sync on 18 Dec/);
    expect(youTubeVisibility(null, now)).toEqual({ key: "unknown", label: "On YouTube", asOf: null });
    expect(youTubeVisibility({ privacy: "public", publishAt: null, syncedAt: null }, now).asOf).toBeNull();
  });
});
