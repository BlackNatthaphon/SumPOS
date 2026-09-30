CREATE TABLE `channel_prices` (
	`tenant_id` text NOT NULL,
	`channel_id` text NOT NULL,
	`product_id` text NOT NULL,
	`price` integer NOT NULL,
	PRIMARY KEY(`channel_id`, `product_id`)
);
--> statement-breakpoint
CREATE INDEX `channel_prices_tenant_idx` ON `channel_prices` (`tenant_id`);--> statement-breakpoint
ALTER TABLE `channels` ADD `price_markup` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `channels` ADD `price_round` integer DEFAULT 0 NOT NULL;