-- DESTRUCTIVE: wipes all app tables and the migration journal on remote D1.
-- Cloudflare internal _cf_KV is left intact.
-- After this, rerun: pnpm deploy:infra --profile <stage>

PRAGMA foreign_keys = OFF;

DROP TRIGGER IF EXISTS manga_translations_ad;
DROP TRIGGER IF EXISTS manga_translations_au;
DROP TRIGGER IF EXISTS manga_translations_ai;
DROP TRIGGER IF EXISTS manga_ad;
DROP TRIGGER IF EXISTS manga_au;
DROP TRIGGER IF EXISTS manga_ai;

DROP TABLE IF EXISTS manga_translations_fts;
DROP TABLE IF EXISTS manga_fts;

DROP TABLE IF EXISTS manga_sources;
DROP TABLE IF EXISTS manga_translations;
DROP TABLE IF EXISTS pages;
DROP TABLE IF EXISTS chapters;
DROP TABLE IF EXISTS collection_manga;
DROP TABLE IF EXISTS reading_progress;
DROP TABLE IF EXISTS manga_dex_sync;
DROP TABLE IF EXISTS manga;
DROP TABLE IF EXISTS collections;
DROP TABLE IF EXISTS processed_jobs;
DROP TABLE IF EXISTS accounts;
DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS verifications;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS d1_migrations;

PRAGMA foreign_keys = ON;
