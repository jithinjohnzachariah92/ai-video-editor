ALTER TABLE `projects` ADD `kind` text DEFAULT 'project' NOT NULL;--> statement-breakpoint
-- conversations without a project (names starting with _, e.g. _ideas) are spaces, not videos
UPDATE `projects` SET `kind` = 'space' WHERE substr(`name`, 1, 1) = '_';
