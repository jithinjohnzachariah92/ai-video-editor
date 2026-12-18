/**
 * The package's description as YouTube has it or will get it. In order of truth:
 *   uploaded  the exact text sent with this render's finished upload (stored with the upload row)
 *   sending   the exact text of an upload still going out
 *   final     the toolkit's upload body for the current package (`ave package --final`, via the readiness
 *             check), so {{chapters}} and {{link:…}} show filled in exactly as they'll be uploaded
 *   written   the package as written, when no upload body can be built yet, saying why
 * A failed or cancelled upload never reached YouTube, so it says nothing: the next upload sends `final`.
 * Pure: the rule for filling placeholders stays in the toolkit (ave/youtube/package.py), never copied here.
 */
export interface DescriptionPreview {
  text: string;
  source: "uploaded" | "sending" | "final" | "written";
  note: string | null;
}

export const PREVIEW_LABELS: Record<DescriptionPreview["source"], string | null> = {
  uploaded: "as uploaded",
  sending: "as being uploaded",
  final: "as it will appear on YouTube",
  written: null,
};

const description = (snippet: Record<string, unknown> | null | undefined): string | null =>
  typeof snippet?.description === "string" ? snippet.description : null;

// only a hint that the text has something to fill; which placeholders are valid is the toolkit's rule
const HAS_PLACEHOLDER = /\{\{[^}]*\}\}/;

export const descriptionPreview = (input: {
  written: string;
  /** This render's newest upload row: its status and the snippet it sent (or is sending). */
  upload: { status: string; snippet: Record<string, unknown> | null } | null;
  finalSnippet: Record<string, unknown> | null;
  problems: string[];
}): DescriptionPreview => {
  const status = input.upload?.status;
  const sent = status === "done" || status === "uploading" ? description(input.upload?.snippet) : null;
  if (sent !== null) return { text: sent, source: status === "done" ? "uploaded" : "sending", note: null };
  const final = description(input.finalSnippet);
  if (final !== null) return { text: final, source: "final", note: null };
  if (!HAS_PLACEHOLDER.test(input.written)) return { text: input.written, source: "written", note: null };
  const why = input.problems.length ? " The upload can't be built yet: see what's missing below." : "";
  return { text: input.written, source: "written", note: `Placeholders like {{chapters}} are filled in at upload.${why}` };
};
