-- Rename favorites → library (product language + counters).
UPDATE `collections` SET `kind` = 'library' WHERE `kind` = 'favorites';
--> statement-breakpoint
UPDATE `collections` SET `name` = 'Library' WHERE `kind` = 'library' AND lower(`name`) IN ('favorites', 'library');
--> statement-breakpoint
DROP INDEX IF EXISTS `collections_user_favorites_uniq`;
--> statement-breakpoint
CREATE UNIQUE INDEX `collections_user_library_uniq` ON `collections` (`user_id`) WHERE `kind` = 'library';
--> statement-breakpoint
ALTER TABLE `manga` RENAME COLUMN `favorites_count` TO `library_count`;
--> statement-breakpoint
ALTER TABLE `manga` RENAME COLUMN `like_favorites_overlap_count` TO `like_library_overlap_count`;
