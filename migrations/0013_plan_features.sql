ALTER TABLE `plans` ADD `features` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `tenant_settings` ADD `stock_enabled` integer DEFAULT true NOT NULL;--> statement-breakpoint
-- Starting feature sets (editable later on the super-admin plans page):
-- trial = everything, Basic = core POS only, Pro = everything except AI, Business = everything.
UPDATE `plans` SET `features` = '["stock","promotions","loyalty_plus","queue","timeclock","tax_invoice","ai"]' WHERE `id` = 'plan-trial';--> statement-breakpoint
UPDATE `plans` SET `features` = '[]' WHERE `id` = 'plan-basic';--> statement-breakpoint
UPDATE `plans` SET `features` = '["stock","promotions","loyalty_plus","queue","timeclock","tax_invoice"]' WHERE `id` = 'plan-pro';--> statement-breakpoint
INSERT OR IGNORE INTO `plans` (`id`, `code`, `name`, `price_monthly`, `max_branches`, `max_users`, `max_products`, `features`, `active`) VALUES
  ('plan-business', 'business', 'Business', 149000, 10, 100, 5000, '["stock","promotions","loyalty_plus","queue","timeclock","tax_invoice","ai"]', 1);--> statement-breakpoint
-- shops already on Basic were using every feature: keep them working by moving them to Pro
UPDATE `tenants` SET `plan_id` = 'plan-pro' WHERE `plan_id` = 'plan-basic';
