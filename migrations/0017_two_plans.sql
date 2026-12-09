-- Two plans only: Free (never expires) and Pro (paid). A shop whose Pro period ends keeps
-- working on Free instead of being locked; new shops try Pro free for 14 days.
INSERT OR IGNORE INTO `plans` (`id`, `code`, `name`, `price_monthly`, `max_branches`, `max_users`, `max_products`, `features`, `active`) VALUES
  ('plan-free', 'free', 'ฟรี', 0, 1, 3, 50, '[]', 1);--> statement-breakpoint
UPDATE `plans` SET `name` = 'Pro', `price_monthly` = 29900, `max_branches` = 3, `max_users` = 20, `max_products` = 1000,
  `features` = '["stock","promotions","loyalty_plus","queue","timeclock","tax_invoice","ai"]', `active` = 1 WHERE `id` = 'plan-pro';--> statement-breakpoint
UPDATE `plans` SET `active` = 0 WHERE `id` IN ('plan-trial', 'plan-basic', 'plan-business');--> statement-breakpoint
UPDATE `tenants` SET `plan_id` = 'plan-pro' WHERE `plan_id` IN ('plan-trial', 'plan-business');--> statement-breakpoint
UPDATE `tenants` SET `plan_id` = 'plan-free' WHERE `plan_id` = 'plan-basic' OR `plan_id` IS NULL;
