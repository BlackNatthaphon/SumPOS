ALTER TABLE `orders` ADD `claim_token` text;--> statement-breakpoint
CREATE UNIQUE INDEX `orders_claim_idx` ON `orders` (`tenant_id`,`claim_token`);