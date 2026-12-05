CREATE TABLE `draft_hero_stats` (
	`patch` text NOT NULL,
	`bracket` text NOT NULL,
	`day` integer NOT NULL,
	`hero_id` integer NOT NULL,
	`games` integer NOT NULL,
	`wins` integer NOT NULL,
	PRIMARY KEY(`patch`, `bracket`, `day`, `hero_id`)
);
--> statement-breakpoint
CREATE TABLE `draft_matchups` (
	`patch` text NOT NULL,
	`bracket` text NOT NULL,
	`day` integer NOT NULL,
	`hero_a` integer NOT NULL,
	`hero_b` integer NOT NULL,
	`games` integer NOT NULL,
	`a_wins` integer NOT NULL,
	PRIMARY KEY(`patch`, `bracket`, `day`, `hero_a`, `hero_b`)
);
--> statement-breakpoint
CREATE TABLE `draft_stat_days` (
	`patch` text NOT NULL,
	`bracket` text NOT NULL,
	`day` integer NOT NULL,
	`matches` integer NOT NULL,
	`complete` integer NOT NULL,
	`fetched_at` integer NOT NULL,
	`source` text NOT NULL,
	PRIMARY KEY(`patch`, `bracket`, `day`)
);
--> statement-breakpoint
CREATE TABLE `draft_synergy` (
	`patch` text NOT NULL,
	`bracket` text NOT NULL,
	`day` integer NOT NULL,
	`hero_a` integer NOT NULL,
	`hero_b` integer NOT NULL,
	`games` integer NOT NULL,
	`a_wins` integer NOT NULL,
	PRIMARY KEY(`patch`, `bracket`, `day`, `hero_a`, `hero_b`)
);
--> statement-breakpoint
CREATE TABLE `hero_positions` (
	`hero_id` integer NOT NULL,
	`position` integer NOT NULL,
	`games` integer NOT NULL,
	`fetched_at` integer NOT NULL,
	`source` text NOT NULL,
	PRIMARY KEY(`hero_id`, `position`)
);
