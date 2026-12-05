ALTER TABLE `cosmetic_items` ADD `model_path` text;--> statement-breakpoint
ALTER TABLE `heroes` ADD `model_path` text;--> statement-breakpoint
DROP TABLE `model_assets`;--> statement-breakpoint
CREATE TABLE `model_assets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`model_key` text NOT NULL,
	`format` text NOT NULL,
	`local_path` text NOT NULL,
	`size_bytes` integer,
	`license` text NOT NULL,
	`source_url` text,
	`added_at` integer DEFAULT (unixepoch()) NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX `model_assets_key` ON `model_assets` (`model_key`);
