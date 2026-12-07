CREATE TABLE `creator_edit_reviews` (
	`youtube_id` text NOT NULL,
	`field` text NOT NULL,
	`posted_hash` text NOT NULL,
	`outcome` text NOT NULL,
	`note` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) NOT NULL,
	PRIMARY KEY(`youtube_id`, `field`, `posted_hash`)
);
