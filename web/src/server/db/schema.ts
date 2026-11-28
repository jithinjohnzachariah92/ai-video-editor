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

export const publications = sqliteTable("publications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  videoId: integer("video_id").notNull().unique().references(() => videos.id, { onDelete: "cascade" }),
  youtubeId: text("youtube_id").notNull().unique(),
  privacy: text("privacy", { enum: ["private", "unlisted", "public", "scheduled"] }).notNull(),
  publishedAt: text("published_at"),
  createdAt: createdAt(),
});

export const metricSnapshots = sqliteTable("metric_snapshots", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  publicationId: integer("publication_id").notNull().references(() => publications.id, { onDelete: "cascade" }),
  day: text("day").notNull(),
  views: integer("views"),
  watchHours: real("watch_hours"),
  avgViewPercent: real("avg_view_percent"),
  impressionsCtr: real("impressions_ctr"),
  subscribersGained: integer("subscribers_gained"),
  trafficSources: text("traffic_sources", { mode: "json" }),
  searchTerms: text("search_terms", { mode: "json" }),
}, (t) => [uniqueIndex("metric_snapshots_publication_day").on(t.publicationId, t.day)]);

export const retentionPoints = sqliteTable("retention_points", {
  publicationId: integer("publication_id").notNull().references(() => publications.id, { onDelete: "cascade" }),
  /** 0..1 position in the video. */
  position: real("position").notNull(),
  audienceRatio: real("audience_ratio").notNull(),
  capturedOn: text("captured_on").notNull(),
}, (t) => [primaryKey({ columns: [t.publicationId, t.capturedOn, t.position] })]);

export const experiments = sqliteTable("experiments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  hypothesis: text("hypothesis").notNull(),
  techniqueKey: text("technique_key"),
  metric: text("metric").notNull(),
  minVideos: integer("min_videos").notNull().default(3),
  status: text("status", { enum: ["proposed", "running", "kept", "rejected"] }).notNull().default("proposed"),
  sources: text("sources", { mode: "json" }),
  result: text("result"),
  createdAt: createdAt(),
});

export const experimentVideos = sqliteTable("experiment_videos", {
  experimentId: integer("experiment_id").notNull().references(() => experiments.id, { onDelete: "cascade" }),
  videoId: integer("video_id").notNull().references(() => videos.id, { onDelete: "cascade" }),
  arm: text("arm", { enum: ["test", "control"] }).notNull().default("test"),
}, (t) => [primaryKey({ columns: [t.experimentId, t.videoId] })]);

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
