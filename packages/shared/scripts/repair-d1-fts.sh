#!/usr/bin/env bash
# Repair corrupted FTS5 indexes on a local Miniflare D1 SQLite file.
# Keeps all manga/chapter/page data — only drops and rebuilds search indexes.
#
# Usage:
#   pnpm db:repair:fts
#   pnpm db:repair:fts -- /path/to/miniflare-....sqlite
#
# Stop `pnpm dev` first so the DB file is not locked.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
DEFAULT_GLOB="$ROOT/.alchemy/local/d1/cloudflare-runtime-D1DatabaseObject/*.sqlite"
LEGACY_GLOB="$ROOT/.alchemy/miniflare/v3/d1/miniflare-D1DatabaseObject/*.sqlite"

resolve_db() {
  if [[ "${1:-}" == "--" ]]; then
    shift
  fi
  if [[ -n "${1:-}" ]]; then
    echo "$1"
    return
  fi
  local candidates=()
  while IFS= read -r file; do
    [[ "$(basename "$file")" == "metadata.sqlite" ]] && continue
    candidates+=("$file")
  done < <(compgen -G "$DEFAULT_GLOB" || true)
  if [[ ${#candidates[@]} -eq 0 ]]; then
    while IFS= read -r file; do
      [[ "$(basename "$file")" == "metadata.sqlite" ]] && continue
      candidates+=("$file")
    done < <(compgen -G "$LEGACY_GLOB" || true)
  fi
  if [[ ${#candidates[@]} -eq 0 ]]; then
    echo "No local D1 database found under $DEFAULT_GLOB" >&2
    echo "Pass the path explicitly: pnpm db:repair:fts -- /path/to/db.sqlite" >&2
    exit 1
  fi
  if [[ ${#candidates[@]} -gt 1 ]]; then
    echo "Multiple D1 databases found; using largest file:" >&2
    ls -laS "${candidates[@]}" >&2
  fi
  # Pick the largest non-metadata sqlite (the actual catalog DB).
  local best=""
  local best_size=0
  for file in "${candidates[@]}"; do
    local size
    size=$(stat -c%s "$file")
    if (( size > best_size )); then
      best="$file"
      best_size=$size
    fi
  done
  echo "$best"
}

DB="$(resolve_db "${1:-}")"

if ! command -v sqlite3 >/dev/null 2>&1; then
  echo "sqlite3 is required but not installed." >&2
  exit 1
fi

if command -v fuser >/dev/null 2>&1; then
  if fuser "$DB" >/dev/null 2>&1; then
    echo "ERROR: $DB is in use (stop pnpm dev first)." >&2
    fuser -v "$DB" >&2 || true
    exit 1
  fi
fi

BACKUP="${DB}.bak-$(date +%s)"
cp "$DB" "$BACKUP"
echo "Backed up to $BACKUP"
echo "Repairing FTS indexes in $DB"

sqlite3 "$DB" <<'SQL'
-- 1. Drop FTS sync triggers (updates fail while these point at corrupt FTS).
DROP TRIGGER IF EXISTS manga_ai;
DROP TRIGGER IF EXISTS manga_au;
DROP TRIGGER IF EXISTS manga_ad;
DROP TRIGGER IF EXISTS manga_translations_ai;
DROP TRIGGER IF EXISTS manga_translations_au;
DROP TRIGGER IF EXISTS manga_translations_ad;

-- 2. Drop corrupt FTS virtual tables (+ shadow tables).
DROP TABLE IF EXISTS manga_fts;
DROP TABLE IF EXISTS manga_translations_fts;

-- 3. Recreate FTS tables.
CREATE VIRTUAL TABLE manga_fts USING fts5(
  title, description,
  content='manga',
  content_rowid='rowid'
);

CREATE VIRTUAL TABLE manga_translations_fts USING fts5(
  title, description, alt_titles,
  content='manga_translations',
  content_rowid='rowid'
);

-- 4. Repopulate from content tables (rebuild command can fail on corrupt indexes).
INSERT INTO manga_fts(rowid, title, description)
SELECT rowid, title, coalesce(description, '')
FROM manga;

INSERT INTO manga_translations_fts(rowid, title, description, alt_titles)
SELECT
  rowid,
  title,
  coalesce(description, ''),
  (CASE WHEN alt_titles IS NULL OR alt_titles = '[]'
    THEN ''
    ELSE (SELECT group_concat(value, ' ') FROM json_each(alt_titles))
  END)
FROM manga_translations;

-- 5. Restore sync triggers.
CREATE TRIGGER manga_ai AFTER INSERT ON manga BEGIN
  INSERT INTO manga_fts(rowid, title, description)
  VALUES (new.rowid, new.title, coalesce(new.description, ''));
END;

CREATE TRIGGER manga_au AFTER UPDATE ON manga BEGIN
  INSERT INTO manga_fts(manga_fts, rowid, title, description)
    VALUES('delete', old.rowid, old.title, coalesce(old.description, ''));
  INSERT INTO manga_fts(rowid, title, description)
    VALUES(new.rowid, new.title, coalesce(new.description, ''));
END;

CREATE TRIGGER manga_ad AFTER DELETE ON manga BEGIN
  INSERT INTO manga_fts(manga_fts, rowid, title, description)
    VALUES('delete', old.rowid, old.title, coalesce(old.description, ''));
END;

CREATE TRIGGER manga_translations_ai AFTER INSERT ON manga_translations BEGIN
  INSERT INTO manga_translations_fts(rowid, title, description, alt_titles)
  VALUES (
    new.rowid,
    new.title,
    coalesce(new.description, ''),
    (CASE WHEN new.alt_titles IS NULL OR new.alt_titles = '[]'
      THEN ''
      ELSE (SELECT group_concat(value, ' ') FROM json_each(new.alt_titles))
    END)
  );
END;

CREATE TRIGGER manga_translations_au AFTER UPDATE ON manga_translations BEGIN
  INSERT INTO manga_translations_fts(manga_translations_fts, rowid, title, description, alt_titles)
    VALUES(
      'delete',
      old.rowid,
      old.title,
      coalesce(old.description, ''),
      (CASE WHEN old.alt_titles IS NULL OR old.alt_titles = '[]'
        THEN ''
        ELSE (SELECT group_concat(value, ' ') FROM json_each(old.alt_titles))
      END)
    );
  INSERT INTO manga_translations_fts(rowid, title, description, alt_titles)
  VALUES (
    new.rowid,
    new.title,
    coalesce(new.description, ''),
    (CASE WHEN new.alt_titles IS NULL OR new.alt_titles = '[]'
      THEN ''
      ELSE (SELECT group_concat(value, ' ') FROM json_each(new.alt_titles))
    END)
  );
END;

CREATE TRIGGER manga_translations_ad AFTER DELETE ON manga_translations BEGIN
  INSERT INTO manga_translations_fts(manga_translations_fts, rowid, title, description, alt_titles)
    VALUES(
      'delete',
      old.rowid,
      old.title,
      coalesce(old.description, ''),
      (CASE WHEN old.alt_titles IS NULL OR old.alt_titles = '[]'
        THEN ''
        ELSE (SELECT group_concat(value, ' ') FROM json_each(old.alt_titles))
      END)
    );
END;
SQL

sqlite3 "$DB" "PRAGMA wal_checkpoint(TRUNCATE);"
sqlite3 "$DB" "VACUUM;"

# Sanity check: a write through the FTS trigger must succeed.
TEST_ID="$(sqlite3 "$DB" "SELECT id FROM manga WHERE deleted_at IS NULL LIMIT 1;")"
if [[ -n "$TEST_ID" ]]; then
  sqlite3 "$DB" "UPDATE manga SET description = coalesce(description, '') WHERE id = '$TEST_ID';"
fi

MANGA_COUNT="$(sqlite3 "$DB" "SELECT count(*) FROM manga;")"
FTS_COUNT="$(sqlite3 "$DB" "SELECT count(*) FROM manga_fts;")"
echo "Done. manga=$MANGA_COUNT rows, manga_fts=$FTS_COUNT rows."
echo "Restart pnpm dev if it was running."
