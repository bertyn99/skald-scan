-- 0007: Cross-source dedup + queue job recovery.
-- Manual migration (NOT drizzle-kit managed). Idempotent.

-- C2 fix: Partial unique index prevents duplicate manga rows with the same
-- canonical_match_key. Partial (WHERE NOT NULL) because manga without an
-- original-language title have NULL matchKey and should NOT conflict.
CREATE UNIQUE INDEX IF NOT EXISTS manga_match_key_uniq
  ON manga (canonical_match_key)
  WHERE canonical_match_key IS NOT NULL;
--> statement-breakpoint

-- H1 fix: Track when a job was claimed so stuck 'processing' rows can be
-- reclaimed after a timeout (Worker eviction, OOM, deploy).
ALTER TABLE processed_jobs ADD COLUMN claimed_at integer;
