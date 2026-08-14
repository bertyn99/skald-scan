CREATE TABLE `manga_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`manga_id` text NOT NULL,
	`source_id` text NOT NULL,
	`source_manga_id` text NOT NULL,
	`source_url` text,
	`original_title` text,
	`original_lang` text,
	`match_key` text,
	`per_locale_titles` text,
	`is_primary` integer DEFAULT false NOT NULL,
	`auto_sync_enabled` integer DEFAULT true NOT NULL,
	`sync_status` text DEFAULT 'idle' NOT NULL,
	`last_synced_at` integer,
	`last_error` text,
	`remote_chapter_count` integer,
	`languages` text,
	`last_metadata_refresh_at` integer,
	`created_at` integer,
	`updated_at` integer,
	FOREIGN KEY (`manga_id`) REFERENCES `manga`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `manga_sources_manga_source_uniq` ON `manga_sources` (`manga_id`,`source_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `manga_sources_source_manga_uniq` ON `manga_sources` (`source_id`,`source_manga_id`);--> statement-breakpoint
CREATE INDEX `manga_sources_match_key_idx` ON `manga_sources` (`match_key`,`original_lang`);--> statement-breakpoint
CREATE INDEX `manga_sources_sync_due_idx` ON `manga_sources` (`auto_sync_enabled`,`sync_status`,`last_synced_at`);--> statement-breakpoint
CREATE INDEX `manga_sources_primary_idx` ON `manga_sources` (`manga_id`,`is_primary`);--> statement-breakpoint
ALTER TABLE `chapters` ADD `source_id` text DEFAULT 'mangadex' NOT NULL;--> statement-breakpoint
ALTER TABLE `chapters` ADD `source_chapter_id` text;--> statement-breakpoint
ALTER TABLE `chapters` ADD `sort_order` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `chapters` ADD `published` integer DEFAULT true NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `chapters_source_chapter_uniq` ON `chapters` (`source_id`,`source_chapter_id`);--> statement-breakpoint
CREATE INDEX `chapters_source_idx` ON `chapters` (`manga_id`,`source_id`);--> statement-breakpoint
CREATE INDEX `chapters_published_idx` ON `chapters` (`manga_id`,`published`,`sort_order`);--> statement-breakpoint
ALTER TABLE `manga` ADD `canonical_original_title` text;--> statement-breakpoint
ALTER TABLE `manga` ADD `canonical_original_lang` text;--> statement-breakpoint
ALTER TABLE `manga` ADD `canonical_match_key` text;--> statement-breakpoint
ALTER TABLE `manga` ADD `published` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `manga` ADD `merged_into_id` text;--> statement-breakpoint
CREATE INDEX `manga_match_key_idx` ON `manga` (`canonical_match_key`);--> statement-breakpoint
CREATE INDEX `manga_published_idx` ON `manga` (`published`);--> statement-breakpoint
CREATE INDEX `manga_merged_into_idx` ON `manga` (`merged_into_id`);--> statement-breakpoint
ALTER TABLE `pages` ADD `source_id` text DEFAULT 'mangadex' NOT NULL;