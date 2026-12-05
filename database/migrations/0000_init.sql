CREATE TABLE `abilities` (
	`key` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`behavior` text,
	`damage_type` text,
	`cooldown` text,
	`mana_cost` text,
	`image_path` text,
	`source_id` text NOT NULL,
	`data_version` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `cosmetic_compatibility` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_id` integer NOT NULL,
	`rule` text NOT NULL,
	`target` text NOT NULL,
	`source_id` text NOT NULL,
	`data_version` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `compat_item_idx` ON `cosmetic_compatibility` (`item_id`);--> statement-breakpoint
CREATE TABLE `cosmetic_favorites` (
	`item_id` integer PRIMARY KEY NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `cosmetic_items` (
	`id` integer PRIMARY KEY NOT NULL,
	`code_name` text NOT NULL,
	`name_en` text NOT NULL,
	`name_ru` text,
	`description_en` text,
	`hero_id` integer,
	`hero_npc` text,
	`slot` text,
	`type` text NOT NULL,
	`rarity` text NOT NULL,
	`rarity_rank` integer NOT NULL,
	`prefab` text NOT NULL,
	`image_inventory` text,
	`official_set_key` text,
	`created_at` text,
	`is_default` integer DEFAULT false NOT NULL,
	`is_persona` integer DEFAULT false NOT NULL,
	`changes_hero_model` integer DEFAULT false NOT NULL,
	`has_model` integer DEFAULT false NOT NULL,
	`obtainable` integer DEFAULT true NOT NULL,
	`bundle_item_ids` text,
	`source_id` text NOT NULL,
	`data_version` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `cos_hero_slot_idx` ON `cosmetic_items` (`hero_id`,`slot`);--> statement-breakpoint
CREATE INDEX `cos_type_idx` ON `cosmetic_items` (`type`);--> statement-breakpoint
CREATE INDEX `cos_rarity_idx` ON `cosmetic_items` (`rarity_rank`);--> statement-breakpoint
CREATE INDEX `cos_created_idx` ON `cosmetic_items` (`created_at`);--> statement-breakpoint
CREATE INDEX `cos_name_idx` ON `cosmetic_items` (`name_en`);--> statement-breakpoint
CREATE TABLE `cosmetic_official_sets` (
	`key` text PRIMARY KEY NOT NULL,
	`name_en` text NOT NULL,
	`name_ru` text,
	`hero_id` integer,
	`item_ids` text NOT NULL,
	`bundle_item_id` integer,
	`source_id` text NOT NULL,
	`data_version` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `cosmetic_recent_views` (
	`item_id` integer PRIMARY KEY NOT NULL,
	`viewed_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `cosmetic_set_items` (
	`set_id` integer NOT NULL,
	`slot_name` text NOT NULL,
	`item_id` integer NOT NULL,
	PRIMARY KEY(`set_id`, `slot_name`),
	FOREIGN KEY (`set_id`) REFERENCES `cosmetic_sets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `cosmetic_sets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`hero_id` integer NOT NULL,
	`name` text NOT NULL,
	`is_favorite` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `sets_hero_idx` ON `cosmetic_sets` (`hero_id`);--> statement-breakpoint
CREATE TABLE `cosmetic_slots` (
	`hero_id` integer NOT NULL,
	`slot_name` text NOT NULL,
	`slot_index` integer NOT NULL,
	`label_key` text,
	`label_ru` text,
	`label_en` text,
	`display_in_loadout` integer DEFAULT true NOT NULL,
	`is_persona_slot` integer DEFAULT false NOT NULL,
	`can_equip_from` text,
	`source_id` text NOT NULL,
	`data_version` text NOT NULL,
	PRIMARY KEY(`hero_id`, `slot_name`)
);
--> statement-breakpoint
CREATE TABLE `data_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`url` text NOT NULL,
	`content_hash` text,
	`etag` text,
	`fetched_at` integer
);
--> statement-breakpoint
CREATE TABLE `data_versions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`version` text NOT NULL,
	`patch` text,
	`origin` text NOT NULL,
	`imported_at` integer DEFAULT (unixepoch()) NOT NULL,
	`is_current` integer DEFAULT false NOT NULL,
	`stats` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `data_versions_version_unique` ON `data_versions` (`version`);--> statement-breakpoint
CREATE TABLE `hero_abilities` (
	`hero_id` integer NOT NULL,
	`ability_key` text NOT NULL,
	`kind` text NOT NULL,
	`position` integer NOT NULL,
	`level` integer,
	`label` text,
	PRIMARY KEY(`hero_id`, `ability_key`, `kind`)
);
--> statement-breakpoint
CREATE TABLE `heroes` (
	`id` integer PRIMARY KEY NOT NULL,
	`npc_name` text NOT NULL,
	`short_name` text NOT NULL,
	`localized_name` text NOT NULL,
	`primary_attr` text NOT NULL,
	`attack_type` text NOT NULL,
	`roles` text NOT NULL,
	`stats` text NOT NULL,
	`source_id` text NOT NULL,
	`data_version` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `heroes_npc_name_unique` ON `heroes` (`npc_name`);--> statement-breakpoint
CREATE INDEX `heroes_name_idx` ON `heroes` (`localized_name`);--> statement-breakpoint
CREATE TABLE `items` (
	`id` integer PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`cost` integer,
	`description` text,
	`components` text,
	`attributes` text,
	`cooldown` integer,
	`mana_cost` integer,
	`is_neutral` integer DEFAULT false NOT NULL,
	`image_path` text,
	`source_id` text NOT NULL,
	`data_version` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `items_key_unique` ON `items` (`key`);--> statement-breakpoint
CREATE TABLE `model_assets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`owner_kind` text NOT NULL,
	`owner_id` integer NOT NULL,
	`format` text NOT NULL,
	`local_path` text NOT NULL,
	`license` text NOT NULL,
	`source_url` text,
	`added_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `patches` (
	`name` text PRIMARY KEY NOT NULL,
	`released_at` integer,
	`source_id` text NOT NULL,
	`data_version` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `steam_inventory` (
	`asset_id` text PRIMARY KEY NOT NULL,
	`steam_id` text NOT NULL,
	`item_id` integer,
	`market_hash_name` text NOT NULL,
	`icon_url` text,
	`tradable` integer DEFAULT false NOT NULL,
	`synced_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `inv_item_idx` ON `steam_inventory` (`item_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `inv_asset_owner` ON `steam_inventory` (`steam_id`,`asset_id`);--> statement-breakpoint
CREATE TABLE `viewer_presets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`lighting` text NOT NULL,
	`background` text NOT NULL,
	`camera` text,
	`is_default` integer DEFAULT false NOT NULL
);
