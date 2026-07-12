-- Migration 0010: Add scrollPosition + deviceLabel to reading_progress, create reading_preferences table

-- 1. Add scroll_position and device_label columns to reading_progress
ALTER TABLE reading_progress ADD COLUMN scroll_position REAL;
ALTER TABLE reading_progress ADD COLUMN device_label TEXT;

-- 2. Create reading_preferences table (mangaId=NULL means global default)
CREATE TABLE `reading_preferences` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL REFERENCES `users`(`id`),
	`manga_id` text REFERENCES `manga`(`id`) ON UPDATE no action ON DELETE cascade,
	`reading_mode` text NOT NULL,
	`quality` text NOT NULL,
	`precache_enabled` integer DEFAULT true NOT NULL,
	`created_at` integer,
	`updated_at` integer
);

-- 3. Partial unique indexes for SQLite NULL semantics
-- Per-series: one preference per (user, manga) where manga_id is NOT NULL
CREATE UNIQUE INDEX `reading_prefs_user_manga_idx` ON `reading_preferences` (`user_id`,`manga_id`) WHERE manga_id IS NOT NULL;
-- Global: one preference per user where manga_id IS NULL
CREATE UNIQUE INDEX `reading_prefs_user_global_idx` ON `reading_preferences` (`user_id`) WHERE manga_id IS NULL;
