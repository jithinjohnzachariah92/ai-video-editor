CREATE TABLE `uploads` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` integer NOT NULL,
	`run_id` text NOT NULL,
	`status` text DEFAULT 'uploading' NOT NULL,
	`file_path` text NOT NULL,
	`total_bytes` integer NOT NULL,
	`bytes_sent` integer DEFAULT 0 NOT NULL,
	`session_uri` text,
	`metadata` text NOT NULL,
	`thumbnail_path` text,
	`thumbnail_status` text DEFAULT 'pending' NOT NULL,
	`thumbnail_error` text,
	`youtube_id` text,
	`error` text,
	`started_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) NOT NULL,
	`finished_at` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `uploads_project_run` ON `uploads` (`project_id`,`run_id`);