-- Migration 0012: Add critical indexes for hot query paths
-- Addresses performance issues identified in the project review:
--   1. processed_jobs(claimed_at, status) — full table scan on every queue job claim
--   2. processed_jobs(status, processed_at) — admin jobs page + pruneProcessedJobs routine
--   3. collections(user_id) — all per-user collection listings (table had zero indexes)
--   4. reading_progress(user_id, last_read_at) — bookshelf ordering
--   5. users(created_at) — admin users list ORDER BY created_at DESC
--   6. chapters(manga_id, language, chapter_number) — language-filtered chapter listing
--
-- All statements use IF NOT EXISTS so re-running is safe (idempotent).

CREATE INDEX IF NOT EXISTS `processed_jobs_claim_idx` ON `processed_jobs` (`claimed_at`, `status`);
CREATE INDEX IF NOT EXISTS `processed_jobs_status_processed_idx` ON `processed_jobs` (`status`, `processed_at`);
CREATE INDEX IF NOT EXISTS `collections_user_id_idx` ON `collections` (`user_id`);
CREATE INDEX IF NOT EXISTS `reading_progress_last_read_idx` ON `reading_progress` (`user_id`, `last_read_at`);
CREATE INDEX IF NOT EXISTS `users_created_at_idx` ON `users` (`created_at`);
CREATE INDEX IF NOT EXISTS `chapters_manga_lang_num_idx` ON `chapters` (`manga_id`, `language`, `chapter_number`);
