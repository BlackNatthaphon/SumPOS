CREATE TABLE `refunds` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`order_id` text NOT NULL,
	`shift_id` text,
	`refund_no` text NOT NULL,
	`method` text NOT NULL,
	`amount` integer NOT NULL,
	`reason` text NOT NULL,
	`items` text NOT NULL,
	`restocked` integer DEFAULT false NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `refunds_order_idx` ON `refunds` (`order_id`);--> statement-breakpoint
CREATE INDEX `refunds_tenant_created_idx` ON `refunds` (`tenant_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `refunds_shift_idx` ON `refunds` (`shift_id`);--> statement-breakpoint
ALTER TABLE `order_items` ADD `returned_qty` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `products` ADD `is_service` integer DEFAULT false NOT NULL;