ALTER TABLE `customers` ADD `line_user_id` text;--> statement-breakpoint
CREATE UNIQUE INDEX `customers_tenant_line_idx` ON `customers` (`tenant_id`,`line_user_id`);--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `line_basic_id` text;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `line_member_push` integer DEFAULT true NOT NULL;