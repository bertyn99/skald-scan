-- Sync-range / admit query shapes:
--   chapters range SELECT: manga_id + chapter_number BETWEEN
--   scoped pending admit: manga_id + status + next_attempt_at
--   live Processing / reclaim: manga_id + status + updated_at
--   processed_jobs by chapter: persisted chapter_id instead of json_extract
ALTER TABLE `processed_jobs` ADD `chapter_id` text;
UPDATE `processed_jobs`
SET `chapter_id` = json_extract(`metadata`, '$.chapterId')
WHERE `chapter_id` IS NULL
  AND json_extract(`metadata`, '$.chapterId') IS NOT NULL;

CREATE INDEX IF NOT EXISTS `chapters_manga_num_idx` ON `chapters` (`manga_id`, `chapter_number`);
CREATE INDEX IF NOT EXISTS `chapters_manga_status_updated_idx` ON `chapters` (`manga_id`, `status`, `updated_at`);
CREATE INDEX IF NOT EXISTS `chapters_manga_pending_admit_idx` ON `chapters` (`manga_id`, `status`, `next_attempt_at`, `chapter_number`);
CREATE INDEX IF NOT EXISTS `processed_jobs_chapter_status_idx` ON `processed_jobs` (`chapter_id`, `status`);
