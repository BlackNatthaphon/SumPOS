CREATE TABLE `queue_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`queue_no` text NOT NULL,
	`name` text NOT NULL,
	`phone` text,
	`party_size` integer DEFAULT 2 NOT NULL,
	`status` text DEFAULT 'waiting' NOT NULL,
	`token` text NOT NULL,
	`line_user_id` text,
	`created_at` integer NOT NULL,
	`called_at` integer
);
--> statement-breakpoint
CREATE INDEX `queue_branch_idx` ON `queue_entries` (`tenant_id`,`branch_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `queue_token_idx` ON `queue_entries` (`token`);--> statement-breakpoint
CREATE TABLE `time_clock` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`user_id` text NOT NULL,
	`in_at` integer NOT NULL,
	`out_at` integer
);
--> statement-breakpoint
CREATE INDEX `time_clock_tenant_idx` ON `time_clock` (`tenant_id`,`in_at`);--> statement-breakpoint
CREATE INDEX `time_clock_user_idx` ON `time_clock` (`user_id`,`in_at`);--> statement-breakpoint
ALTER TABLE `customers` ADD `birthday` text;--> statement-breakpoint
ALTER TABLE `customers` ADD `last_winback_at` integer;--> statement-breakpoint
ALTER TABLE `customers` ADD `birthday_sent_year` integer;--> statement-breakpoint
ALTER TABLE `payments` ADD `slip_ref` text;--> statement-breakpoint
CREATE UNIQUE INDEX `payments_slip_idx` ON `payments` (`tenant_id`,`slip_ref`);--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `winback_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `winback_days` integer DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `winback_promotion_id` text;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `birthday_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `birthday_promotion_id` text;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `review_url` text;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `site_enabled` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `site_about` text;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `site_hours` text;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `site_map_url` text;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `ai_tips_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `tenants` ADD `referred_by` text;--> statement-breakpoint
ALTER TABLE `tenants` ADD `referral_rewarded_at` integer;