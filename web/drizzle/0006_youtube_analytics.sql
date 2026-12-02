CREATE TABLE `sync_state` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `yt_daily_metrics` (
	`youtube_id` text NOT NULL,
	`day` text NOT NULL,
	`views` integer DEFAULT 0 NOT NULL,
	`engaged_views` integer,
	`minutes_watched` real DEFAULT 0 NOT NULL,
	`average_view_duration` real,
	`average_view_percentage` real,
	`likes` integer,
	`comments` integer,
	`shares` integer,
	`subscribers_gained` integer,
	PRIMARY KEY(`youtube_id`, `day`)
);
--> statement-breakpoint
CREATE TABLE `yt_reach_daily` (
	`youtube_id` text NOT NULL,
	`day` text NOT NULL,
	`impressions` integer NOT NULL,
	`ctr` real NOT NULL,
	PRIMARY KEY(`youtube_id`, `day`)
);
--> statement-breakpoint
CREATE TABLE `yt_reports_read` (
	`report_id` text PRIMARY KEY NOT NULL,
	`start_time` text,
	`rows` integer NOT NULL,
	`read_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `yt_retention` (
	`youtube_id` text NOT NULL,
	`position` real NOT NULL,
	`watch_ratio` real NOT NULL,
	`relative_performance` real,
	`captured_on` text NOT NULL,
	PRIMARY KEY(`youtube_id`, `position`)
);
--> statement-breakpoint
CREATE TABLE `yt_search_terms` (
	`youtube_id` text NOT NULL,
	`term` text NOT NULL,
	`views` integer NOT NULL,
	`captured_on` text NOT NULL,
	PRIMARY KEY(`youtube_id`, `term`)
);
--> statement-breakpoint
CREATE TABLE `yt_traffic` (
	`youtube_id` text NOT NULL,
	`source` text NOT NULL,
	`views` integer NOT NULL,
	`minutes_watched` real,
	`captured_on` text NOT NULL,
	PRIMARY KEY(`youtube_id`, `source`)
);
--> statement-breakpoint
CREATE TABLE `yt_videos` (
	`youtube_id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`published_at` text,
	`duration_seconds` real,
	`vertical` integer,
	`privacy` text,
	`thumbnail_url` text,
	`view_count` integer,
	`like_count` integer,
	`comment_count` integer,
	`project` text,
	`synced_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `yt_videos_project` ON `yt_videos` (`project`);