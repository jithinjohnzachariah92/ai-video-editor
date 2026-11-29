/**
 * How the Content page sorts projects, in one pure place so the tabs, their counts and the filter agree.
 * Tabs follow what a video is (like YouTube Studio's Videos / Shorts): long videos, shorts, tests and
 * scratch, and archived projects. Within a tab, the filter narrows by where the video stands.
 */
import type { Stage } from "@/lib/projectStage";

export const CONTENT_TABS = ["videos", "shorts", "tests", "archived"] as const;
export type ContentTab = (typeof CONTENT_TABS)[number];
export const TAB_LABELS: Record<ContentTab, string> = { videos: "Videos", shorts: "Shorts", tests: "Tests & scratch", archived: "Archived" };

export const STAGE_FILTERS = ["all", "ready", "youtube", "progress"] as const;
export type StageFilter = (typeof STAGE_FILTERS)[number];
export const FILTER_LABELS: Record<StageFilter, string> = {
  all: "All", ready: "Ready to publish", youtube: "On YouTube", progress: "In progress",
};

export const contentTab = (p: { kind: "video" | "short"; stage: Stage; archived: boolean }): ContentTab =>
  p.archived ? "archived" : p.stage === "test" ? "tests" : p.kind === "short" ? "shorts" : "videos";

export const stageFilter = (stage: Stage): Exclude<StageFilter, "all"> =>
  stage === "ready" ? "ready" : stage === "uploaded" ? "youtube" : "progress";

export const matchesFilter = (stage: Stage, filter: StageFilter): boolean => filter === "all" || stageFilter(stage) === filter;

/** The tab or filter from a query value, falling back to the default for anything unknown. */
export const parseTab = (value: string | undefined): ContentTab =>
  (CONTENT_TABS as readonly string[]).includes(value ?? "") ? (value as ContentTab) : "videos";
export const parseFilter = (value: string | undefined): StageFilter =>
  (STAGE_FILTERS as readonly string[]).includes(value ?? "") ? (value as StageFilter) : "all";

/** Case-insensitive search over what the creator can see in the row. */
export const matchesSearch = (q: string, fields: (string | null | undefined)[]): boolean => {
  const needle = q.trim().toLowerCase();
  return !needle || fields.some((f) => (f ?? "").toLowerCase().includes(needle));
};
