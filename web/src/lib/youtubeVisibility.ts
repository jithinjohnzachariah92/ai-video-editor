/**
 * Who can see a video on YouTube now, as of the last channel sync: public, unlisted, private, or scheduled
 * (private with a publish time still ahead). The studio uploads privately and the creator publishes in
 * YouTube Studio, so this is read back from YouTube, never assumed. Pure, shared by the pages and tests.
 */
export interface YouTubeFacts {
  privacy: string | null;
  /** status.publishAt: when a private video is scheduled to go public. */
  publishAt: string | null;
  /** When the studio last read the video from YouTube. */
  syncedAt: string | null;
}

export interface Visibility {
  key: "public" | "unlisted" | "private" | "scheduled" | "unknown";
  label: string;
  /** "as of …" for a tooltip, so a status that is only as fresh as the last sync says so. */
  asOf: string | null;
}

/** A time in the server's local zone: the studio runs on the creator's own Mac, so that is theirs. Call it on the
 * server only (pages pass the strings down), so server and browser never format differently. */
const when = (ms: number) =>
  new Date(ms).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export const youTubeVisibility = (facts: YouTubeFacts | null, now = Date.now()): Visibility => {
  const synced = facts?.syncedAt ? Date.parse(facts.syncedAt) : Number.NaN;
  const asOf = Number.isNaN(synced) ? null : `as of the sync on ${when(synced)}`;
  switch (facts?.privacy) {
    case "public": return { key: "public", label: "Public on YouTube", asOf };
    case "unlisted": return { key: "unlisted", label: "Unlisted on YouTube", asOf };
    case "private": {
      const at = facts.publishAt ? Date.parse(facts.publishAt) : Number.NaN;
      if (Number.isNaN(at)) return { key: "private", label: "Private on YouTube", asOf };
      if (at > now) return { key: "scheduled", label: `Scheduled for ${when(at)}`, asOf };
      // a sync after the scheduled time is the truth: YouTube kept it private
      if (!Number.isNaN(synced) && synced >= at) return { key: "private", label: "Private on YouTube", asOf };
      // YouTube publishes at the scheduled time; the sync just hasn't seen it since
      return { key: "public", label: "Public on YouTube", asOf: `went public as scheduled on ${when(at)}; the next sync confirms it` };
    }
    default: return { key: "unknown", label: "On YouTube", asOf: null };
  }
};
