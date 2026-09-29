CREATE TABLE `promotions` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`value` integer DEFAULT 0 NOT NULL,
	`buy_qty` integer DEFAULT 1 NOT NULL,
	`get_qty` integer DEFAULT 1 NOT NULL,
	`product_ids` text DEFAULT '[]' NOT NULL,
	`category_ids` text DEFAULT '[]' NOT NULL,
	`min_subtotal` integer DEFAULT 0 NOT NULL,
	`code` text,
	`days` text DEFAULT '[]' NOT NULL,
	`start_time` text,
	`end_time` text,
	`starts_at` integer,
	`ends_at` integer,
	`max_uses` integer,
	`used_count` integer DEFAULT 0 NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `promotions_tenant_idx` ON `promotions` (`tenant_id`);--> statement-breakpoint
CREATE TABLE `tax_invoices` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`order_id` text NOT NULL,
	`invoice_no` text NOT NULL,
	`buyer_name` text NOT NULL,
	`buyer_tax_id` text NOT NULL,
	`buyer_branch` text DEFAULT '00000' NOT NULL,
	`buyer_address` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tax_invoices_order_idx` ON `tax_invoices` (`order_id`);--> statement-breakpoint
CREATE INDEX `tax_invoices_tenant_idx` ON `tax_invoices` (`tenant_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `branches` ADD `tax_branch_code` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `promo_discount` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `promotions` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `coupon_code` text;--> statement-breakpoint
ALTER TABLE `tenants` ADD `delete_requested_at` integer;