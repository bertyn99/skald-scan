-- FTS5 external-content tables cannot UPDATE/DELETE the virtual table.
-- The old manga_au / manga_translations_au triggers used UPDATE SET and
-- corrupted the index on every manga UPDATE (prepared Import writes a stub,
-- then handleImportManga UPDATEs it → "database disk image is malformed").
-- Recreate indexes with the official delete-command + INSERT triggers.

DROP TRIGGER IF EXISTS manga_ai;
--> statement-breakpoint
DROP TRIGGER IF EXISTS manga_au;
--> statement-breakpoint
DROP TRIGGER IF EXISTS manga_ad;
--> statement-breakpoint
DROP TRIGGER IF EXISTS manga_translations_ai;
--> statement-breakpoint
DROP TRIGGER IF EXISTS manga_translations_au;
--> statement-breakpoint
DROP TRIGGER IF EXISTS manga_translations_ad;
--> statement-breakpoint
DROP TABLE IF EXISTS manga_fts;
--> statement-breakpoint
DROP TABLE IF EXISTS manga_translations_fts;
--> statement-breakpoint
CREATE VIRTUAL TABLE manga_fts USING fts5(
  title, description,
  content='manga',
  content_rowid='rowid'
);
--> statement-breakpoint
CREATE VIRTUAL TABLE manga_translations_fts USING fts5(
  title, description, alt_titles,
  content='manga_translations',
  content_rowid='rowid'
);
--> statement-breakpoint
INSERT INTO manga_fts(rowid, title, description)
SELECT rowid, title, coalesce(description, '')
FROM manga;
--> statement-breakpoint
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
--> statement-breakpoint
CREATE TRIGGER manga_ai AFTER INSERT ON manga BEGIN
  INSERT INTO manga_fts(rowid, title, description)
  VALUES (new.rowid, new.title, coalesce(new.description, ''));
END;
--> statement-breakpoint
CREATE TRIGGER manga_au AFTER UPDATE ON manga BEGIN
  INSERT INTO manga_fts(manga_fts, rowid, title, description)
    VALUES('delete', old.rowid, old.title, coalesce(old.description, ''));
  INSERT INTO manga_fts(rowid, title, description)
    VALUES(new.rowid, new.title, coalesce(new.description, ''));
END;
--> statement-breakpoint
CREATE TRIGGER manga_ad AFTER DELETE ON manga BEGIN
  INSERT INTO manga_fts(manga_fts, rowid, title, description)
    VALUES('delete', old.rowid, old.title, coalesce(old.description, ''));
END;
--> statement-breakpoint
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
--> statement-breakpoint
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
--> statement-breakpoint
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
