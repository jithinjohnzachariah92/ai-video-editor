import { describe, expect, it } from "vitest";

import { descriptionPreview } from "@/lib/packagePreview";

const written = "Our day out.\n\n{{chapters}}\n\nFull route: {{link:london_christmas_lights}}";
const base = { written, upload: null, finalSnippet: null, problems: [] as string[] };
const upload = (status: string) => ({ status, snippet: { description: "As sent" } });

describe("description preview", () => {
  it("shows what was actually uploaded for this render, over anything rebuilt since", () => {
    const preview = descriptionPreview({ ...base, upload: upload("done"), finalSnippet: { description: "Rebuilt" } });
    expect(preview).toEqual({ text: "As sent", source: "uploaded", note: null });
    expect(descriptionPreview({ ...base, upload: upload("uploading") }).source).toBe("sending");
  });

  it("ignores an upload that failed or was cancelled: it never reached YouTube, the next upload sends the current text", () => {
    for (const status of ["failed", "cancelled"]) {
      expect(descriptionPreview({ ...base, upload: upload(status), finalSnippet: { description: "Current" } }))
        .toEqual({ text: "Current", source: "final", note: null });
    }
  });

  it("shows exactly what YouTube will get when the upload can be built", () => {
    const final = "Our day out.\n\n0:00 Intro\n1:05 Westminster\n\nFull route: https://youtu.be/x";
    expect(descriptionPreview({ ...base, finalSnippet: { description: final } })).toEqual({ text: final, source: "final", note: null });
  });

  it("shows the written text with a note when it can't be built, pointing at the problems listed", () => {
    const preview = descriptionPreview({ ...base, problems: ["upload london_christmas_lights first"] });
    expect(preview).toMatchObject({ text: written, source: "written" });
    expect(preview.note).toBe("Placeholders like {{chapters}} are filled in at upload. The upload can't be built yet: see what's missing below.");
    expect(descriptionPreview(base).note).toBe("Placeholders like {{chapters}} are filled in at upload.");
  });

  it("ignores a snippet whose description isn't text, and adds no note to plain text", () => {
    expect(descriptionPreview({ ...base, finalSnippet: { description: 42 } }).source).toBe("written");
    expect(descriptionPreview({ ...base, written: "Plain text", problems: ["title too long"] }))
      .toEqual({ text: "Plain text", source: "written", note: null });
  });
});
