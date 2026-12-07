CREATE TABLE `match_details` (
	`match_id` integer PRIMARY KEY NOT NULL,
	`parsed` integer DEFAULT 0 NOT NULL,
	`data` text NOT NULL,
	`fetched_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `player_matches` (
	`account_id` integer NOT NULL,
	`match_id` integer NOT NULL,
	`hero_id` integer NOT NULL,
	`start_time` integer NOT NULL,
	`won` integer,
	`lobby_type` integer,
	`has_details` integer DEFAULT 0 NOT NULL,
	`data` text NOT NULL,
	`imported_at` integer NOT NULL,
	PRIMARY KEY(`account_id`, `match_id`)
);
--> statement-breakpoint
CREATE INDEX `player_matches_time_idx` ON `player_matches` (`account_id`,`start_time`);--> statement-breakpoint
CREATE TABLE `player_profiles` (
	`account_id` integer PRIMARY KEY NOT NULL,
	`name` text,
	`avatar` text,
	`rank_tier` integer,
	`last_sync_at` integer,
	`fetched_at` integer NOT NULL
);
