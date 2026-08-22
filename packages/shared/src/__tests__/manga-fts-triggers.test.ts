import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'

import { mangaFtsSql, mangaTranslationsFtsSql } from '../schema/catalog'

function applyStatements(db: DatabaseSync, statements: readonly string[]) {
  for (const statement of statements) {
    db.exec(statement)
  }
}

describe('manga FTS5 external-content triggers', () => {
  it('keeps manga_fts searchable after an import-shaped UPDATE', () => {
    const db = new DatabaseSync(':memory:')
    db.exec(`CREATE TABLE manga (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT
    )`)
    applyStatements(db, mangaFtsSql)

    db.exec(`INSERT INTO manga (id, title, description)
      VALUES ('ff4cf37e-3b5e-4fc2-9194-916bc98cbf58', 'Importing…', NULL)`)

    db.exec(`UPDATE manga SET
      title = 'Flame Comics',
      description = 'We are a scanlation group'
      WHERE id = 'ff4cf37e-3b5e-4fc2-9194-916bc98cbf58'`)

    const indexed = db.prepare('SELECT title, description FROM manga_fts').get() as {
      title: string
      description: string
    }

    expect(indexed).toEqual({
      title: 'Flame Comics',
      description: 'We are a scanlation group'
    })
  })

  it('keeps manga_translations_fts searchable after an UPDATE', () => {
    const db = new DatabaseSync(':memory:')
    db.exec(`CREATE TABLE manga_translations (
      manga_id TEXT NOT NULL,
      language TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      alt_titles TEXT
    )`)
    applyStatements(db, mangaTranslationsFtsSql)

    db.exec(`INSERT INTO manga_translations (manga_id, language, title, description, alt_titles)
      VALUES ('m1', 'en', 'Stub', NULL, '[]')`)

    db.exec(`UPDATE manga_translations SET
      title = 'Star-Embracing Swordmaster',
      description = 'A knight of blue moonlight',
      alt_titles = '["Swordmaster"]'
      WHERE manga_id = 'm1'`)

    const byDescription = db.prepare(
      `SELECT title FROM manga_translations_fts WHERE manga_translations_fts MATCH 'moonlight'`
    ).get() as { title: string } | undefined
    const byAltTitle = db.prepare(
      `SELECT title FROM manga_translations_fts WHERE manga_translations_fts MATCH 'Swordmaster'`
    ).get() as { title: string } | undefined

    expect(byDescription?.title).toBe('Star-Embracing Swordmaster')
    expect(byAltTitle?.title).toBe('Star-Embracing Swordmaster')
  })
})
