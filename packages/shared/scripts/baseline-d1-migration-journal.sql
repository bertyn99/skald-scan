-- One-time repair: sync d1_migrations with an existing schema so Alchemy deploy can continue.
-- Only run if schema is already at 0008 (sync_priority column on manga_sources).
-- Then: pnpm deploy:infra --profile bertyn

DELETE FROM d1_migrations;

INSERT INTO d1_migrations (id, name, applied_at) VALUES
  ('00001', '0000_initial.sql', datetime('now')),
  ('00002', '0001_manga_fts.sql', datetime('now')),
  ('00003', '0002_translations.sql', datetime('now')),
  ('00004', '0003_translations_fts.sql', datetime('now')),
  ('00005', '0004_backfill_translations.sql', datetime('now')),
  ('00006', '0005_remarkable_invisible_woman.sql', datetime('now')),
  ('00007', '0006_unique_smasher.sql', datetime('now')),
  ('00008', '0006b_backfill_sources.sql', datetime('now')),
  ('00009', '0007_dedup_and_recovery.sql', datetime('now')),
  ('00010', '0008_sync_priority.sql', datetime('now'));
