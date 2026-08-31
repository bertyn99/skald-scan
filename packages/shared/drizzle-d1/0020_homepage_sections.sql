CREATE TABLE `homepage_sections` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`overline` text,
	`title` text NOT NULL,
	`enabled` integer DEFAULT 1 NOT NULL,
	`sort_order` integer NOT NULL,
	`created_at` integer,
	`updated_at` integer
);
--> statement-breakpoint
CREATE INDEX `homepage_sections_sort_idx` ON `homepage_sections` (`sort_order`);
--> statement-breakpoint
CREATE TABLE `homepage_section_items` (
	`section_id` text NOT NULL,
	`manga_id` text NOT NULL,
	`sort_order` integer NOT NULL,
	PRIMARY KEY(`section_id`, `manga_id`),
	FOREIGN KEY (`section_id`) REFERENCES `homepage_sections`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`manga_id`) REFERENCES `manga`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `homepage_section_items_section_sort_idx` ON `homepage_section_items` (`section_id`, `sort_order`);
--> statement-breakpoint
INSERT INTO `homepage_sections` (`id`, `type`, `overline`, `title`, `enabled`, `sort_order`, `created_at`, `updated_at`) VALUES
  ('featured', 'featured', 'Featured', 'Start here', 1, 0, 0, 0),
  ('continue_reading', 'continue_reading', 'Resume', 'Continue Reading', 1, 1, 0, 0),
  ('staff_picks', 'curated_rail', 'Editorial', 'Staff Picks', 1, 2, 0, 0),
  ('popular', 'algo_popular', 'Trending', 'Popular This Week', 1, 3, 0, 0),
  ('rising', 'algo_rising', 'Rising', 'On the Rise', 1, 4, 0, 0),
  ('genres', 'algo_genres', 'Browse', 'Genres', 1, 5, 0, 0);
