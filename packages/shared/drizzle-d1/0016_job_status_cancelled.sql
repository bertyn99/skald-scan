-- Backfill: intentional cancels used to be stored as failed + metadata.cancelled.
-- Distinct `cancelled` Job status (see docs/adr/0001-distinct-cancelled-job-status.md).
UPDATE `processed_jobs`
SET `status` = 'cancelled'
WHERE `status` = 'failed'
  AND json_extract(`metadata`, '$.cancelled') = 1;
