CREATE TABLE `yt_video_traits` (
	`youtube_id` text NOT NULL,
	`key` text NOT NULL,
	`value` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`youtube_id`, `key`)
);
