ALTER TABLE `customers` ADD `stamps` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `customers` ADD `stamp_rewards` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `stamp_rewards_used` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `stamp_discount` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `stamps_earned` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `stamp_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `stamp_goal` integer DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `stamp_product_ids` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `stamp_category_ids` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `stamp_reward_name` text;