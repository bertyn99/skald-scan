-- Retryable Page downloads: Pending + backoff instead of terminal Unavailable.
ALTER TABLE `chapters` ADD `download_attempt_count` integer DEFAULT 0 NOT NULL;
ALTER TABLE `chapters` ADD `next_attempt_at` integer;
CREATE INDEX `chapters_pending_admit_idx` ON `chapters` (`status`, `next_attempt_at`);
