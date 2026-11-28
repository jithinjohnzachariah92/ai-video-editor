ALTER TABLE `agent_sessions` ADD `scope` text DEFAULT 'edit' NOT NULL;--> statement-breakpoint
ALTER TABLE `agent_turns` ADD `scope` text DEFAULT 'edit' NOT NULL;--> statement-breakpoint
ALTER TABLE `uploads` ADD `processing` text;--> statement-breakpoint
ALTER TABLE `uploads` ADD `processing_percent` integer;--> statement-breakpoint
ALTER TABLE `uploads` ADD `processing_time_left_ms` integer;--> statement-breakpoint
ALTER TABLE `uploads` ADD `processing_reason` text;--> statement-breakpoint
ALTER TABLE `uploads` ADD `processing_checked_at` text;