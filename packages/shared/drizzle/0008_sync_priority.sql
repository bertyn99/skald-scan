-- Migration 0008: Replace isPrimary boolean with syncPriority integer
-- syncPriority: 0 = highest priority (replaces isPrimary=true), null = disabled (replaces isPrimary=false)

-- 1. Add the new column
ALTER TABLE manga_sources ADD COLUMN sync_priority INTEGER;

-- 2. Migrate data: isPrimary=true → syncPriority=0
UPDATE manga_sources SET sync_priority = 0 WHERE is_primary = 1;

-- 3. Drop the old index on isPrimary
DROP INDEX IF EXISTS manga_sources_primary_idx;

-- 4. Drop the old column
ALTER TABLE manga_sources DROP COLUMN is_primary;

-- 5. Create new index on syncPriority (only non-null values matter for sync)
CREATE INDEX manga_sources_sync_priority_idx ON manga_sources(manga_id, sync_priority) WHERE sync_priority IS NOT NULL;
