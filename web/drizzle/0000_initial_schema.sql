CREATE TABLE `agent_sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` integer NOT NULL,
	`sdk_session_id` text NOT NULL,
	`started_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) NOT NULL,
	`last_active_at` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agent_sessions_sdk_session_id_unique` ON `agent_sessions` (`sdk_session_id`);--> statement-breakpoint
CREATE TABLE `approvals` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` integer NOT NULL,
	`gate` text NOT NULL,
	`decision` text DEFAULT 'pending' NOT NULL,
	`subject_ref` text,
	`note` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) NOT NULL,
	`decided_at` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `approvals_project_gate` ON `approvals` (`project_id`,`gate`);--> statement-breakpoint
CREATE TABLE `experiment_videos` (
	`experiment_id` integer NOT NULL,
	`video_id` integer NOT NULL,
	`arm` text DEFAULT 'test' NOT NULL,
	PRIMARY KEY(`experiment_id`, `video_id`),
	FOREIGN KEY (`experiment_id`) REFERENCES `experiments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`video_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `experiments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`hypothesis` text NOT NULL,
	`technique_key` text,
	`metric` text NOT NULL,
	`min_videos` integer DEFAULT 3 NOT NULL,
	`status` text DEFAULT 'proposed' NOT NULL,
	`sources` text,
	`result` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `insight_videos` (
	`insight_id` integer NOT NULL,
	`video_id` integer NOT NULL,
	PRIMARY KEY(`insight_id`, `video_id`),
	FOREIGN KEY (`insight_id`) REFERENCES `insights`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`video_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `insights` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`statement` text NOT NULL,
	`metric` text NOT NULL,
	`sample_size` integer NOT NULL,
	`date_range` text NOT NULL,
	`confidence` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `metric_snapshots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`publication_id` integer NOT NULL,
	`day` text NOT NULL,
	`views` integer,
	`watch_hours` real,
	`avg_view_percent` real,
	`impressions_ctr` real,
	`subscribers_gained` integer,
	`traffic_sources` text,
	`search_terms` text,
	FOREIGN KEY (`publication_id`) REFERENCES `publications`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `metric_snapshots_publication_day` ON `metric_snapshots` (`publication_id`,`day`);--> statement-breakpoint
CREATE TABLE `packages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`video_id` integer NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`chapters` text,
	`tags` text,
	`thumbnail_path` text,
	`chosen` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) NOT NULL,
	FOREIGN KEY (`video_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `projects` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`brief` text,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) NOT NULL,
	`archived_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `projects_name_unique` ON `projects` (`name`);--> statement-breakpoint
CREATE TABLE `publications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`video_id` integer NOT NULL,
	`youtube_id` text NOT NULL,
	`privacy` text NOT NULL,
	`published_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) NOT NULL,
	FOREIGN KEY (`video_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `publications_video_id_unique` ON `publications` (`video_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `publications_youtube_id_unique` ON `publications` (`youtube_id`);--> statement-breakpoint
CREATE TABLE `renders` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`video_id` integer NOT NULL,
	`run_id` text NOT NULL,
	`path` text NOT NULL,
	`settings_hash` text,
	`encoder` text,
	`loudness_lufs` real,
	`manifest` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) NOT NULL,
	FOREIGN KEY (`video_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `renders_run_id_unique` ON `renders` (`run_id`);--> statement-breakpoint
CREATE TABLE `retention_points` (
	`publication_id` integer NOT NULL,
	`position` real NOT NULL,
	`audience_ratio` real NOT NULL,
	`captured_on` text NOT NULL,
	PRIMARY KEY(`publication_id`, `captured_on`, `position`),
	FOREIGN KEY (`publication_id`) REFERENCES `publications`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `storyboard_versions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` integer NOT NULL,
	`version` integer NOT NULL,
	`storyboard` text NOT NULL,
	`hash` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `storyboard_versions_project_version` ON `storyboard_versions` (`project_id`,`version`);--> statement-breakpoint
CREATE TABLE `technique_uses` (
	`video_id` integer NOT NULL,
	`technique_id` integer NOT NULL,
	`params` text,
	PRIMARY KEY(`video_id`, `technique_id`),
	FOREIGN KEY (`video_id`) REFERENCES `videos`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`technique_id`) REFERENCES `techniques`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `techniques` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`key` text NOT NULL,
	`category` text NOT NULL,
	`description` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `techniques_key_unique` ON `techniques` (`key`);--> statement-breakpoint
CREATE TABLE `videos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` integer NOT NULL,
	`parent_id` integer,
	`kind` text NOT NULL,
	`format` text NOT NULL,
	`duration_seconds` real,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `videos_project` ON `videos` (`project_id`);--> statement-breakpoint
CREATE INDEX `videos_parent` ON `videos` (`parent_id`);