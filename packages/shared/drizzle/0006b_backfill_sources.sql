-- 0006b: Backfill manga_sources from manga_dex_sync + populate new columns.
-- Manual migration (NOT drizzle-kit managed). Idempotent: uses INSERT OR IGNORE
-- and UPDATE ... WHERE ... IS NULL guards.
--
-- This is a best-effort backfill using SQLite built-ins. The matchKey computed
-- here (lower() + strip basic punctuation) is LESS thorough than the JS
-- normalizeMatchKey() function (which does NFKC + full Unicode punctuation
-- stripping). The next sync cycle will overwrite it with the proper value.

--> statement-breakpoint

-- 1. Migrate manga_dex_sync rows into manga_sources.
--    Every existing manga with a MangaDex link gets a primary source row.
INSERT OR IGNORE INTO manga_sources (
  id,
  manga_id,
  source_id,
  source_manga_id,
  is_primary,
  auto_sync_enabled,
  sync_status,
  last_synced_at,
  last_error,
  remote_chapter_count,
  languages,
  last_metadata_refresh_at,
  created_at,
  updated_at
)
SELECT
  'src_' || mds.manga_id,
  mds.manga_id,
  'mangadex',
  COALESCE(m.manga_dex_id, mds.manga_id),
  1, -- is_primary = true (only source before multi-source migration)
  COALESCE(mds.auto_sync_enabled, 1),
  COALESCE(mds.sync_status, 'idle'),
  mds.last_synced_at,
  mds.last_error,
  mds.remote_chapter_count,
  mds.languages,
  mds.last_metadata_refresh_at,
  COALESCE(mds.created_at, m.created_at, (strftime('%s', 'now') * 1000)),
  COALESCE(mds.updated_at, m.updated_at, (strftime('%s', 'now') * 1000))
FROM manga_dex_sync mds
JOIN manga m ON m.id = mds.manga_id;

--> statement-breakpoint

-- 2. Backfill manga.canonical_original_title + canonical_match_key.
--    Uses the manga's English title as a placeholder (we don't have the
--    original-language title stored yet). Next sync will update these with
--    the true original-language title from the source.
UPDATE manga
SET canonical_original_title = title,
    canonical_match_key = lower(
      replace(replace(replace(replace(replace(replace(replace(replace(
        title
      , ' ', ''), ':', ''), '!', ''), '?', ''), '.', ''), ',', ''), '-', ''), ''', '')
    )
WHERE canonical_match_key IS NULL
  AND title IS NOT NULL;

--> statement-breakpoint

-- 3. Backfill chapters.source_chapter_id from manga_dex_chapter_id.
UPDATE chapters
SET source_chapter_id = manga_dex_chapter_id
WHERE source_chapter_id IS NULL
  AND manga_dex_chapter_id IS NOT NULL;

--> statement-breakpoint

-- 4. Set chapters.sort_order as a simple ordering by chapter_number * 1000.
--    Gives enough headroom for admin reordering later.
UPDATE chapters
SET sort_order = CAST(chapter_number * 1000 AS INTEGER)
WHERE sort_order = 0;
