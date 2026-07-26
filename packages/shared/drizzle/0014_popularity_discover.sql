-- Popularity, categories, and discover feeds schema

ALTER TABLE `manga` ADD `like_count` integer DEFAULT 0 NOT NULL;
ALTER TABLE `manga` ADD `favorites_count` integer DEFAULT 0 NOT NULL;
ALTER TABLE `manga` ADD `like_favorites_overlap_count` integer DEFAULT 0 NOT NULL;
ALTER TABLE `manga` ADD `source_seed_score` real DEFAULT 0 NOT NULL;
ALTER TABLE `manga` ADD `source_seed_override` real;
ALTER TABLE `manga` ADD `source_seed_set_at` integer;
ALTER TABLE `manga` ADD `popularity_score` real DEFAULT 0 NOT NULL;
ALTER TABLE `manga` ADD `trending_score` real DEFAULT 0 NOT NULL;
ALTER TABLE `manga` ADD `scores_updated_at` integer;
ALTER TABLE `manga` ADD `popularity_hidden` integer DEFAULT 0 NOT NULL;
ALTER TABLE `manga` ADD `popularity_boost_until` integer;
ALTER TABLE `manga` ADD `popularity_boost_factor` real DEFAULT 1 NOT NULL;
ALTER TABLE `manga` ADD `origin_format` text;
ALTER TABLE `manga` ADD `is_webtoon` integer DEFAULT 0 NOT NULL;
ALTER TABLE `manga` ADD `content_rating` text DEFAULT 'general' NOT NULL;

CREATE INDEX `manga_popularity_idx` ON `manga` (`published`, `popularity_hidden`, `popularity_score`);
CREATE INDEX `manga_trending_idx` ON `manga` (`published`, `popularity_hidden`, `trending_score`);
CREATE INDEX `manga_content_rating_idx` ON `manga` (`content_rating`);
CREATE INDEX `manga_boost_until_idx` ON `manga` (`popularity_boost_until`);

CREATE TABLE `manga_likes` (
  `user_id` text NOT NULL,
  `manga_id` text NOT NULL,
  `created_at` integer,
  PRIMARY KEY(`user_id`, `manga_id`),
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
  FOREIGN KEY (`manga_id`) REFERENCES `manga`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE INDEX `manga_likes_manga_created_idx` ON `manga_likes` (`manga_id`, `created_at`);
CREATE INDEX `manga_likes_user_idx` ON `manga_likes` (`user_id`);

CREATE TABLE `manga_categories` (
  `manga_id` text NOT NULL,
  `facet` text NOT NULL,
  `category` text NOT NULL,
  PRIMARY KEY(`manga_id`, `facet`, `category`),
  FOREIGN KEY (`manga_id`) REFERENCES `manga`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE INDEX `manga_categories_facet_category_idx` ON `manga_categories` (`facet`, `category`, `manga_id`);

ALTER TABLE `collections` ADD `kind` text DEFAULT 'custom' NOT NULL;

UPDATE `collections` SET `kind` = 'favorites' WHERE lower(`name`) = 'favorites';

CREATE UNIQUE INDEX `collections_user_favorites_uniq` ON `collections` (`user_id`) WHERE `kind` = 'favorites';

CREATE INDEX `collection_manga_manga_added_idx` ON `collection_manga` (`manga_id`, `added_at`);
