CREATE TABLE `platform_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `subscriptions` ADD `months` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `subscriptions` ADD `created_by` text;--> statement-breakpoint
ALTER TABLE `subscriptions` ADD `reviewed_by` text;--> statement-breakpoint
ALTER TABLE `subscriptions` ADD `reviewed_at` integer;--> statement-breakpoint
CREATE INDEX `subscriptions_status_idx` ON `subscriptions` (`status`);--> statement-breakpoint
-- Default plans; prices in satang. Editable later from the super-admin UI.
INSERT INTO `plans` (`id`, `code`, `name`, `price_monthly`, `max_branches`, `max_users`, `max_products`, `active`) VALUES
  ('plan-trial', 'trial', 'ทดลองใช้', 0, 1, 5, 100, 0),
  ('plan-basic', 'basic', 'Basic', 39900, 1, 5, 200, 1),
  ('plan-pro', 'pro', 'Pro', 79900, 3, 20, 1000, 1);
--> statement-breakpoint
UPDATE `tenants` SET `plan_id` = 'plan-trial' WHERE `plan_id` IS NULL;
