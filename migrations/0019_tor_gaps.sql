ALTER TABLE `order_items` ADD `served_by` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `discount_by` text;--> statement-breakpoint
ALTER TABLE `refunds` ADD `approved_by` text;