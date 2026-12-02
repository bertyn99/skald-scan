DROP INDEX IF EXISTS processed_jobs_claim_idx;
CREATE INDEX IF NOT EXISTS processed_jobs_status_claimed_idx ON processed_jobs (status, claimed_at);
