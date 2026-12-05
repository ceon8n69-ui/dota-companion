CREATE TABLE `build_cache` (
	`hero_id` integer NOT NULL,
	`kind` text NOT NULL,
	`payload` text NOT NULL,
	`patch` text NOT NULL,
	`fetched_at` integer NOT NULL,
	PRIMARY KEY(`hero_id`, `kind`)
);
--> statement-breakpoint
ALTER TABLE `abilities` ADD `ability_id` integer;