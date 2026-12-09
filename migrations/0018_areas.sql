CREATE TABLE `area_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`password_hash` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `area_accounts_email_unique` ON `area_accounts` (`email`);--> statement-breakpoint
CREATE TABLE `area_shops` (
	`id` text PRIMARY KEY NOT NULL,
	`area_id` text NOT NULL,
	`tenant_id` text NOT NULL,
	`branch_id` text,
	`status` text DEFAULT 'invited' NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`joined_at` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `area_shops_area_tenant_idx` ON `area_shops` (`area_id`,`tenant_id`);--> statement-breakpoint
CREATE INDEX `area_shops_tenant_idx` ON `area_shops` (`tenant_id`);--> statement-breakpoint
CREATE TABLE `area_tables` (
	`id` text PRIMARY KEY NOT NULL,
	`area_id` text NOT NULL,
	`name` text NOT NULL,
	`qr_token` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `area_tables_qr_token_unique` ON `area_tables` (`qr_token`);--> statement-breakpoint
CREATE INDEX `area_tables_area_idx` ON `area_tables` (`area_id`);--> statement-breakpoint
CREATE TABLE `areas` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `areas_slug_unique` ON `areas` (`slug`);--> statement-breakpoint
CREATE INDEX `areas_owner_idx` ON `areas` (`owner_id`);--> statement-breakpoint
ALTER TABLE `orders` ADD `area_table_id` text;