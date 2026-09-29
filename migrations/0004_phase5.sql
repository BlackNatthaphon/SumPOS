CREATE TABLE `customers` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`phone` text NOT NULL,
	`name` text,
	`points` integer DEFAULT 0 NOT NULL,
	`visits` integer DEFAULT 0 NOT NULL,
	`total_spent` integer DEFAULT 0 NOT NULL,
	`note` text,
	`last_visit_at` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `customers_tenant_phone_idx` ON `customers` (`tenant_id`,`phone`);--> statement-breakpoint
ALTER TABLE `dining_tables` ADD `qr_token` text;--> statement-breakpoint
ALTER TABLE `order_items` ADD `source` text DEFAULT 'staff' NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `customer_id` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `loyalty_discount` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `points_redeemed` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `points_earned` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `qr_mode` text DEFAULT 'auto' NOT NULL;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `loyalty_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `loyalty_earn_baht` integer DEFAULT 25 NOT NULL;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `loyalty_point_value` integer DEFAULT 100 NOT NULL;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `line_token` text;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `line_secret` text;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `line_targets` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `line_events` text DEFAULT '["shift_close","low_stock","void"]' NOT NULL;