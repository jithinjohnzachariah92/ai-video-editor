CREATE TABLE `experiments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`trait` text NOT NULL,
	`value` text NOT NULL,
	`metric` text NOT NULL,
	`target` integer NOT NULL,
	`hypothesis` text NOT NULL,
	`basis` text NOT NULL,
	`proposed_in` text NOT NULL,
	`status` text NOT NULL,
	`started_at` text NOT NULL,
	`ended_at` text,
	`stop_reason` text,
	`result` text
);
