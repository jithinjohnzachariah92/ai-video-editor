ALTER TABLE `agent_turns` ADD `input_tokens` integer;--> statement-breakpoint
ALTER TABLE `agent_turns` ADD `output_tokens` integer;--> statement-breakpoint
ALTER TABLE `agent_turns` ADD `cache_read_tokens` integer;--> statement-breakpoint
ALTER TABLE `agent_turns` ADD `cache_write_tokens` integer;--> statement-breakpoint
ALTER TABLE `agent_turns` ADD `cost_usd` real;--> statement-breakpoint
ALTER TABLE `agent_turns` ADD `session_totals` text;--> statement-breakpoint
ALTER TABLE `agent_turns` ADD `limit_hit` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `agent_turns` ADD `limit_resets_at` text;--> statement-breakpoint
ALTER TABLE `agent_turns` ADD `plan_window_percent` real;--> statement-breakpoint
ALTER TABLE `agent_turns` ADD `plan_window` text;--> statement-breakpoint
ALTER TABLE `agent_turns` ADD `plan_window_resets_at` text;--> statement-breakpoint
-- Turns recorded before this migration that the plan limit stopped (the SDK's error text says so).
UPDATE `agent_turns` SET `limit_hit` = 1 WHERE `error` LIKE '%hit your%limit%';
