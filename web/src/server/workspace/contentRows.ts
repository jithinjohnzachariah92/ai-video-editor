/** What each row of the Content page shows, built on the server from the files and the database. */
import { join } from "node:path";

import type { StudioDb } from "@/server/db/client";
import { toMediaUrl } from "@/server/media/mediaFiles";
import { paths } from "@/server/workspace/paths";
import type { StagedProject } from "@/server/workspace/projectStages";
import type { ProjectOverview } from "@/server/workspace/projects";
import { readPackage } from "@/server/youtube/packageFiles";
import { currentRenderUpload } from "@/server/youtube/uploadStore";

export interface ContentRow extends StagedProject {
  /** The chosen YouTube thumbnail, else a still of the final render (made on demand), else null. */
  thumbnail: string | null;
  /** The package's first description line (what YouTube shows under the title), if there's a package. */
  description: string | null;
  /** The date that matters most now, and what it is. */
  date: { iso: string; label: "Uploaded" | "Rendered" | "Edited" } | null;
  youtubeId: string | null;
  /** Shorts made from this video (linked by their "parent"). */
  shorts: number;
}

/** The picture that stands for a project: its chosen YouTube thumbnail, else a still of its final render. */
export const projectThumbnail = (p: ProjectOverview, chosenThumbnail?: string | null): string | null => {
  const chosen = chosenThumbnail ? toMediaUrl(join(paths().projects, p.name, chosenThumbnail)) : null;
  return chosen ?? (p.lastRender ? `/api/projects/${encodeURIComponent(p.name)}/poster?run=${encodeURIComponent(p.lastRender.runId)}` : null);
};

export const contentRows = (staged: StagedProject[], db: StudioDb): ContentRow[] => {
  const shortsOf = new Map<string, number>();
  for (const s of staged) if (s.project.parent) shortsOf.set(s.project.parent, (shortsOf.get(s.project.parent) ?? 0) + 1);
  return staged.map((item) => {
    const p = item.project;
    const pkg = p.lastRender ? readPackage(p.name) : null;
    const upload = currentRenderUpload(db, p.name, p.lastRender?.runId);
    const uploadedAt = upload?.status === "done" ? upload.finishedAt : null;
    return {
      ...item,
      thumbnail: projectThumbnail(p, pkg?.data.thumbnail),
      description: pkg?.data.description.split("\n").map((l) => l.trim()).find((l) => l && !l.includes("{{")) ?? null,
      date: uploadedAt ? { iso: uploadedAt, label: "Uploaded" }
        : p.lastRender ? { iso: p.lastRender.renderedAt, label: "Rendered" }
          : p.storyboardChangedAt ? { iso: p.storyboardChangedAt, label: "Edited" } : null,
      youtubeId: upload?.status === "done" ? upload.youtubeId : null,
      shorts: shortsOf.get(p.name) ?? 0,
    };
  });
};
