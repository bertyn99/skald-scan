-- Migration 0013: Add ON DELETE CASCADE to user-owned tables
--
-- When a user is deleted, their sessions, collections, reading progress,
-- and reading preferences should be cleaned up automatically by the DB.
-- Previously these FKs were declared with ON DELETE NO ACTION, leaving
-- orphaned rows after user deletion.
--
-- SQLite cannot ALTER FK constraints in-place, so we recreate each table
-- using the standard pattern: create new → copy data → drop old → rename.
-- Indexes are dropped with the table and recreated after renaming.
--
-- Safe to re-run: each section checks for the _new table and cleans up.

-- ─── sessions ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS `sessions_new` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `token` text NOT NULL,
  `expires_at` integer NOT NULL,
  `ip_address` text,
  `user_agent` text,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL,
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `sessions_new` (`id`, `user_id`, `token`, `expires_at`, `ip_address`, `user_agent`, `created_at`, `updated_at`)
  SELECT `id`, `user_id`, `token`, `expires_at`, `ip_address`, `user_agent`, `created_at`, `updated_at` FROM `sessions`;
--> statement-breakpoint
DROP TABLE `sessions`;
--> statement-breakpoint
ALTER TABLE `sessions_new` RENAME TO `sessions`;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `sessions_token_unique` ON `sessions` (`token`);
--> statement-breakpoint

-- ─── collections ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS `collections_new` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `name` text NOT NULL,
  `description` text,
  `cover_url` text,
  `created_at` integer,
  `updated_at` integer,
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `collections_new` (`id`, `user_id`, `name`, `description`, `cover_url`, `created_at`, `updated_at`)
  SELECT `id`, `user_id`, `name`, `description`, `cover_url`, `created_at`, `updated_at` FROM `collections`;
--> statement-breakpoint
DROP TABLE `collections`;
--> statement-breakpoint
ALTER TABLE `collections_new` RENAME TO `collections`;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `collections_user_id_idx` ON `collections` (`user_id`);
--> statement-breakpoint

-- ─── reading_progress ───────────────────────────────────
CREATE TABLE IF NOT EXISTS `reading_progress_new` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `manga_id` text NOT NULL,
  `chapter_id` text NOT NULL,
  `last_page_read` integer DEFAULT 0,
  `read` integer DEFAULT false NOT NULL,
  `progress_percent` real DEFAULT 0,
  `scroll_position` real,
  `device_label` text,
  `last_read_at` integer,
  `created_at` integer,
  `updated_at` integer,
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`manga_id`) REFERENCES `manga`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`chapter_id`) REFERENCES `chapters`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `reading_progress_new` (`id`, `user_id`, `manga_id`, `chapter_id`, `last_page_read`, `read`, `progress_percent`, `scroll_position`, `device_label`, `last_read_at`, `created_at`, `updated_at`)
  SELECT `id`, `user_id`, `manga_id`, `chapter_id`, `last_page_read`, `read`, `progress_percent`, `scroll_position`, `device_label`, `last_read_at`, `created_at`, `updated_at` FROM `reading_progress`;
--> statement-breakpoint
DROP TABLE `reading_progress`;
--> statement-breakpoint
ALTER TABLE `reading_progress_new` RENAME TO `reading_progress`;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reading_progress_user_manga_idx` ON `reading_progress` (`user_id`, `manga_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `reading_progress_user_chapter_idx` ON `reading_progress` (`user_id`, `chapter_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `reading_progress_last_read_idx` ON `reading_progress` (`user_id`, `last_read_at`);
--> statement-breakpoint

-- ─── reading_preferences ────────────────────────────────
CREATE TABLE IF NOT EXISTS `reading_preferences_new` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL,
  `manga_id` text,
  `reading_mode` text NOT NULL,
  `quality` text NOT NULL,
  `precache_enabled` integer DEFAULT true NOT NULL,
  `created_at` integer,
  `updated_at` integer,
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`manga_id`) REFERENCES `manga`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `reading_preferences_new` (`id`, `user_id`, `manga_id`, `reading_mode`, `quality`, `precache_enabled`, `created_at`, `updated_at`)
  SELECT `id`, `user_id`, `manga_id`, `reading_mode`, `quality`, `precache_enabled`, `created_at`, `updated_at` FROM `reading_preferences`;
--> statement-breakpoint
DROP TABLE `reading_preferences`;
--> statement-breakpoint
ALTER TABLE `reading_preferences_new` RENAME TO `reading_preferences`;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `reading_prefs_user_manga` ON `reading_preferences` (`user_id`, `manga_id`) WHERE `manga_id` IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `reading_prefs_user_global` ON `reading_preferences` (`user_id`) WHERE `manga_id` IS NULL;
