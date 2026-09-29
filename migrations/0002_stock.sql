CREATE TABLE `goods_receipt_items` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`receipt_id` text NOT NULL,
	`ingredient_id` text NOT NULL,
	`qty` real NOT NULL,
	`unit_price` integer NOT NULL,
	`line_total` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `receipt_items_receipt_idx` ON `goods_receipt_items` (`receipt_id`);--> statement-breakpoint
CREATE TABLE `goods_receipts` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`supplier_id` text,
	`doc_no` text,
	`note` text,
	`total` integer NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `receipts_tenant_created_idx` ON `goods_receipts` (`tenant_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `ingredients` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`name` text NOT NULL,
	`unit` text NOT NULL,
	`purchase_unit` text,
	`purchase_factor` real DEFAULT 1 NOT NULL,
	`min_level` real DEFAULT 0 NOT NULL,
	`avg_cost` real DEFAULT 0 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ingredients_tenant_idx` ON `ingredients` (`tenant_id`);--> statement-breakpoint
CREATE TABLE `recipe_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`product_id` text,
	`variant_id` text,
	`modifier_id` text,
	`ingredient_id` text NOT NULL,
	`qty` real NOT NULL
);
--> statement-breakpoint
CREATE INDEX `recipe_product_idx` ON `recipe_lines` (`tenant_id`,`product_id`);--> statement-breakpoint
CREATE INDEX `recipe_modifier_idx` ON `recipe_lines` (`tenant_id`,`modifier_id`);--> statement-breakpoint
CREATE TABLE `stock_levels` (
	`tenant_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`ingredient_id` text NOT NULL,
	`qty` real DEFAULT 0 NOT NULL,
	PRIMARY KEY(`branch_id`, `ingredient_id`)
);
--> statement-breakpoint
CREATE INDEX `stock_levels_tenant_idx` ON `stock_levels` (`tenant_id`,`branch_id`);--> statement-breakpoint
CREATE TABLE `stock_movements` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`branch_id` text NOT NULL,
	`ingredient_id` text NOT NULL,
	`type` text NOT NULL,
	`qty` real NOT NULL,
	`unit_cost` real DEFAULT 0 NOT NULL,
	`ref_type` text,
	`ref_id` text,
	`note` text,
	`created_by` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `movements_tenant_created_idx` ON `stock_movements` (`tenant_id`,`branch_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `movements_ingredient_idx` ON `stock_movements` (`ingredient_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `movements_ref_idx` ON `stock_movements` (`ref_type`,`ref_id`);--> statement-breakpoint
CREATE TABLE `suppliers` (
	`id` text PRIMARY KEY NOT NULL,
	`tenant_id` text NOT NULL,
	`name` text NOT NULL,
	`phone` text,
	`note` text,
	`active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE INDEX `suppliers_tenant_idx` ON `suppliers` (`tenant_id`);--> statement-breakpoint
ALTER TABLE `order_items` ADD `stock_deducted` integer DEFAULT false NOT NULL;