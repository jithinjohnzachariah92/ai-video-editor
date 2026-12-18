/**
 * Studio database schema (SQLite, Drizzle ORM). Mirrors docs/product/data_model.md.
 *
 * Media files stay in the media workspace; rows store paths and hashes. Timestamps are ISO-8601 UTC
 * text, JSON columns hold structured values (storyboards, manifests, chapters, traffic sources).
 * After changing this file run `npm run db:generate` and commit the new migration in drizzle/.
 */
import { sql } from "drizzle-orm";
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const createdAt = () => text("created_at").notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))`);

/**
 * Everything an agent conversation can belong to: a video project, or a space without one (the
 * Ideas space). Queries about videos filter on kind = "project".
 */
export const projects = sqliteTable("projects", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  /** Folder name in projects/ and _working/. */
  name: text("name").notNull().unique(),
  kind: text("kind", { enum: ["project", "space"] }).notNull().default("project"),
  brief: text("brief"),
  status: text("status", { enum: ["active", "archived"] }).notNull().default("active"),
  createdAt: createdAt(),
  archivedAt: text("archived_at"),
});

export const storyboardVersions = sqliteTable("storyboard_versions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  storyboard: text("storyboard", { mode: "json" }).notNull(),
  hash: text("hash").notNull(),
  status: text("status", { enum: ["draft", "approved", "superseded"] }).notNull().default("draft"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("storyboard_versions_project_version").on(t.projectId, t.version)]);

export const agentSessions = sqliteTable("agent_sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  sdkSessionId: text("sdk_session_id").notNull().unique(),
  /** Which of the project's conversations (server/agent/conversations.ts): "edit" or "youtube". */
  scope: text("scope", { enum: ["edit", "youtube"] }).notNull().default("edit"),
  startedAt: text("started_at").notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))`),
  lastActiveAt: text("last_active_at"),
});

/**
 * One agent turn (a message and everything the agent did for it). A turn still "running" when the
 * studio starts again was cut off (restart, logout): it becomes "interrupted" and the page offers Resume.
 */
export const agentTurns = sqliteTable("agent_turns", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  sdkSessionId: text("sdk_session_id"),
  scope: text("scope", { enum: ["edit", "youtube"] }).notNull().default("edit"),
  source: text("source", { enum: ["user", "studio"] }).notNull().default("user"),
  prompt: text("prompt").notNull(),
  status: text("status", { enum: ["running", "done", "failed", "stopped", "interrupted"] }).notNull().default("running"),
  error: text("error"),
  startedAt: text("started_at").notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))`),
  endedAt: text("ended_at"),
  // Plan usage of this turn (agent/turnUsage.ts). Null on turns recorded before usage was measured.
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  cacheReadTokens: integer("cache_read_tokens"),
  cacheWriteTokens: integer("cache_write_tokens"),
  /** The SDK's API-list-price estimate for this turn: a proxy for plan usage, not a bill. */
  costUsd: real("cost_usd"),
  /** The session's running totals after this turn (JSON SessionTotals); the next turn's usage is the difference. */
  sessionTotals: text("session_totals", { mode: "json" }),
  /** The turn was stopped by the plan's usage limit; limitResetsAt says when it lifts. */
  limitHit: integer("limit_hit", { mode: "boolean" }).notNull().default(false),
  limitResetsAt: text("limit_resets_at"),
  /** The latest plan-window reading the SDK reported during the turn (percent used, window, reset time). */
  planWindowPercent: real("plan_window_percent"),
  planWindow: text("plan_window"),
  planWindowResetsAt: text("plan_window_resets_at"),
  /**
   * What the SDK says about the window in practice: its percent (above) is optional and has never arrived, so the
   * status is the headroom signal - allowed (below the warning threshold), allowed_warning (past `threshold` %),
   * rejected (limit hit).
   */
  planWindowStatus: text("plan_window_status", { enum: ["allowed", "allowed_warning", "rejected"] }),
  planWindowThreshold: real("plan_window_threshold"),
  /** Continuing a turn the plan limit stopped, at limitResetsAt (agent/limitResume.ts): scheduled · done · cancelled. */
  autoResume: text("auto_resume", { enum: ["scheduled", "done", "cancelled"] }),
}, (t) => [index("agent_turns_project_idx").on(t.projectId)]);

/**
 * Toolkit runs the studio has acted on once (resumed, woke the agent about, or posted a notice for),
 * so a restart never repeats it.
 */
export const runNotices = sqliteTable("run_notices", {
  runId: text("run_id").primaryKey(),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  status: text("status").notNull(),
  action: text("action", { enum: ["woke_agent", "posted_notice", "resumed", "gave_up", "too_old"] }).notNull(),
  createdAt: createdAt(),
});

/**
 * One upload of a final render to YouTube (always private). The resumable session URI and the bytes
 * sent are kept, so an upload cut off by sleep, a restart or a dropped connection continues where it
 * stopped (a session lasts about a week). A render is never uploaded twice: one "done" row per run.
 */
export const uploads = sqliteTable("uploads", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  runId: text("run_id").notNull(),
  status: text("status", { enum: ["uploading", "done", "failed", "cancelled"] }).notNull().default("uploading"),
  filePath: text("file_path").notNull(),
  totalBytes: integer("total_bytes").notNull(),
  bytesSent: integer("bytes_sent").notNull().default(0),
  sessionUri: text("session_uri"),
  metadata: text("metadata", { mode: "json" }).notNull(),
  thumbnailPath: text("thumbnail_path"),
  thumbnailStatus: text("thumbnail_status", { enum: ["pending", "set", "failed", "none"] }).notNull().default("pending"),
  thumbnailError: text("thumbnail_error"),
  youtubeId: text("youtube_id"),
  /**
   * YouTube's own processing after the bytes arrived (videos.list status + processingDetails), followed
   * until it settles: pending (not asked yet) · processing · ready · failed · rejected · gone (deleted).
   */
  processing: text("processing", { enum: ["pending", "processing", "ready", "failed", "rejected", "gone"] }),
  processingPercent: integer("processing_percent"),
  processingTimeLeftMs: integer("processing_time_left_ms"),
  /** YouTube's reason when processing failed or the video was rejected. */
  processingReason: text("processing_reason"),
  processingCheckedAt: text("processing_checked_at"),
  error: text("error"),
  startedAt: text("started_at").notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))`),
  finishedAt: text("finished_at"),
}, (t) => [index("uploads_project_run").on(t.projectId, t.runId)]);

export const videos = sqliteTable("videos", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  /** Shorts point at the long-form video they were cut from. */
  parentId: integer("parent_id"),
  kind: text("kind", { enum: ["long", "short", "reel", "preview"] }).notNull(),
  format: text("format", { enum: ["landscape", "vertical", "square"] }).notNull(),
  durationSeconds: real("duration_seconds"),
  createdAt: createdAt(),
}, (t) => [index("videos_project").on(t.projectId), index("videos_parent").on(t.parentId)]);

export const renders = sqliteTable("renders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  videoId: integer("video_id").notNull().references(() => videos.id, { onDelete: "cascade" }),
  runId: text("run_id").notNull().unique(),
  path: text("path").notNull(),
  settingsHash: text("settings_hash"),
  encoder: text("encoder"),
  loudnessLufs: real("loudness_lufs"),
  /** Full render manifest (projects/<name>/renders/<run id>.manifest.json). */
  manifest: text("manifest", { mode: "json" }),
  createdAt: createdAt(),
});

export const techniques = sqliteTable("techniques", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  key: text("key").notNull().unique(),
  category: text("category", {
    enum: ["hook", "pacing", "text", "audio", "format", "packaging", "distribution", "visual"],
  }).notNull(),
  description: text("description"),
});

export const techniqueUses = sqliteTable("technique_uses", {
  videoId: integer("video_id").notNull().references(() => videos.id, { onDelete: "cascade" }),
  techniqueId: integer("technique_id").notNull().references(() => techniques.id, { onDelete: "cascade" }),
  params: text("params", { mode: "json" }),
}, (t) => [primaryKey({ columns: [t.videoId, t.techniqueId] })]);

export const packages = sqliteTable("packages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  videoId: integer("video_id").notNull().references(() => videos.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description"),
  chapters: text("chapters", { mode: "json" }),
  tags: text("tags", { mode: "json" }),
  thumbnailPath: text("thumbnail_path"),
  chosen: integer("chosen", { mode: "boolean" }).notNull().default(false),
  createdAt: createdAt(),
});

/*
 * YouTube analytics (server/analytics/). Keyed by the YouTube video id, because the channel's history
 * includes videos the studio didn't make; a video links to its studio project when there is one.
 */

/** Every video on the connected channel, refreshed by the analytics sync (YouTube Data API). */
/**
 * The creator's answer to one change they made on YouTube after approving a package (analytics/packageEdits.ts):
 * "learned" (a playbook rule now covers it) or "one_off" (specific to that video). Keyed by what was posted, so
 * a later, different edit of the same field comes up again.
 */
export const creatorEditReviews = sqliteTable("creator_edit_reviews", {
  youtubeId: text("youtube_id").notNull(),
  field: text("field", { enum: ["title", "description"] }).notNull(),
  postedHash: text("posted_hash").notNull(),
  outcome: text("outcome", { enum: ["learned", "one_off"] }).notNull(),
  note: text("note"),
  reviewedAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.youtubeId, t.field, t.postedHash] })]);

export const ytVideos = sqliteTable("yt_videos", {
  youtubeId: text("youtube_id").primaryKey(),
  title: text("title").notNull(),
  description: text("description"),
  publishedAt: text("published_at"),
  durationSeconds: real("duration_seconds"),
  /** From the video's own stream (owner-only fileDetails): taller than wide. */
  vertical: integer("vertical", { mode: "boolean" }),
  privacy: text("privacy"),
  /** When a private video is scheduled to go public (YouTube status.publishAt). */
  publishAt: text("publish_at"),
  thumbnailUrl: text("thumbnail_url"),
  /** Lifetime counters as YouTube shows them (statistics), refreshed each sync. */
  viewCount: integer("view_count"),
  likeCount: integer("like_count"),
  commentCount: integer("comment_count"),
  /** The studio project this video came from (an upload, or a short posted from the app and linked). */
  project: text("project"),
  syncedAt: text("synced_at").notNull(),
}, (t) => [index("yt_videos_project").on(t.project)]);

/** One day of one video (YouTube Analytics API, dimension day). Days are re-read until they settle. */
export const ytDailyMetrics = sqliteTable("yt_daily_metrics", {
  youtubeId: text("youtube_id").notNull(),
  day: text("day").notNull(),
  views: integer("views").notNull().default(0),
  engagedViews: integer("engaged_views"),
  minutesWatched: real("minutes_watched").notNull().default(0),
  averageViewDuration: real("average_view_duration"),
  averageViewPercentage: real("average_view_percentage"),
  likes: integer("likes"),
  comments: integer("comments"),
  shares: integer("shares"),
  subscribersGained: integer("subscribers_gained"),
}, (t) => [primaryKey({ columns: [t.youtubeId, t.day] })]);

/** Thumbnail impressions and click-through rate per video per day (Reporting API, channel_reach_basic_a1). */
export const ytReachDaily = sqliteTable("yt_reach_daily", {
  youtubeId: text("youtube_id").notNull(),
  day: text("day").notNull(),
  impressions: integer("impressions").notNull(),
  /** 0..1, as YouTube reports it. */
  ctr: real("ctr").notNull(),
}, (t) => [primaryKey({ columns: [t.youtubeId, t.day] })]);

/** The latest retention curve of a video: 100 points across its length (0..1). */
export const ytRetention = sqliteTable("yt_retention", {
  youtubeId: text("youtube_id").notNull(),
  position: real("position").notNull(),
  /** Share of viewers still watching at this point (can exceed 1 where people rewatch). */
  watchRatio: real("watch_ratio").notNull(),
  /** Compared with videos of similar length on YouTube: 0..1, 0.5 = typical. */
  relativePerformance: real("relative_performance"),
  capturedOn: text("captured_on").notNull(),
}, (t) => [primaryKey({ columns: [t.youtubeId, t.position] })]);

/** Where a video's views came from over its life (traffic source types), latest reading. */
export const ytTraffic = sqliteTable("yt_traffic", {
  youtubeId: text("youtube_id").notNull(),
  source: text("source").notNull(),
  views: integer("views").notNull(),
  minutesWatched: real("minutes_watched"),
  capturedOn: text("captured_on").notNull(),
}, (t) => [primaryKey({ columns: [t.youtubeId, t.source] })]);

/** What people searched on YouTube before watching (top 25), latest reading. */
export const ytSearchTerms = sqliteTable("yt_search_terms", {
  youtubeId: text("youtube_id").notNull(),
  term: text("term").notNull(),
  views: integer("views").notNull(),
  capturedOn: text("captured_on").notNull(),
}, (t) => [primaryKey({ columns: [t.youtubeId, t.term] })]);

/**
 * Choices on a channel video that can't be read from its files: what its thumbnail shows, its title
 * style... declared by the agent (YouTube chat) or the creator. Studio-made videos keep theirs in
 * projects/<name>/youtube_traits.json, beside the package.
 */
export const ytVideoTraits = sqliteTable("yt_video_traits", {
  youtubeId: text("youtube_id").notNull(),
  key: text("key").notNull(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull(),
}, (t) => [primaryKey({ columns: [t.youtubeId, t.key] })]);

/** Reporting API reports already read (they stay downloadable for 30-60 days; each is read once). */
export const ytReportsRead = sqliteTable("yt_reports_read", {
  reportId: text("report_id").primaryKey(),
  startTime: text("start_time"),
  rows: integer("rows").notNull(),
  readAt: text("read_at").notNull(),
});

/** Small facts the analytics sync keeps between runs (reporting job id, last sync, last problem). */
export const syncState = sqliteTable("sync_state", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }),
  updatedAt: text("updated_at").notNull(),
});

export const insights = sqliteTable("insights", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  statement: text("statement").notNull(),
  metric: text("metric").notNull(),
  sampleSize: integer("sample_size").notNull(),
  dateRange: text("date_range").notNull(),
  confidence: text("confidence", { enum: ["anecdotal", "emerging", "consistent"] }).notNull(),
  createdAt: createdAt(),
});

export const insightVideos = sqliteTable("insight_videos", {
  insightId: integer("insight_id").notNull().references(() => insights.id, { onDelete: "cascade" }),
  videoId: integer("video_id").notNull().references(() => videos.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.insightId, t.videoId] })]);

export const approvals = sqliteTable("approvals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  gate: text("gate", { enum: ["style", "storyboard", "render", "package", "publish"] }).notNull(),
  decision: text("decision", { enum: ["pending", "approved", "changes_requested"] }).notNull().default("pending"),
  subjectRef: text("subject_ref"),
  note: text("note"),
  createdAt: createdAt(),
  decidedAt: text("decided_at"),
}, (t) => [index("approvals_project_gate").on(t.projectId, t.gate)]);


/**
 * Experiments: a trait value applied on purpose to the next `target` videos of one kind, judged on one growth
 * metric against the channel's usual before the test (src/lib/experiments.ts). Started only after the
 * creator approves it in the chat that proposed it. `result` is re-evaluated each sync and frozen once concluded.
 */
export const experiments = sqliteTable("experiments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind").notNull(),
  trait: text("trait").notNull(),
  value: text("value").notNull(),
  metric: text("metric").notNull(),
  target: integer("target").notNull(),
  hypothesis: text("hypothesis").notNull(),
  basis: text("basis").notNull(),
  proposedIn: text("proposed_in").notNull(),
  status: text("status").notNull(),
  startedAt: text("started_at").notNull(),
  endedAt: text("ended_at"),
  stopReason: text("stop_reason"),
  result: text("result", { mode: "json" }),
});
