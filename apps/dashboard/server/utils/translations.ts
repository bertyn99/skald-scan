import { mangaTranslations } from '@skald-scan/shared'
import type { SourceMangaTranslations } from '@skald-scan/sources'
import { and, eq, inArray, not, sql } from 'drizzle-orm'

import type { DrizzleD1Database } from './drizzle'

// Build translation rows from a Source listing. altTitles is already grouped
// per language so the manga_translations_fts trigger can tokenize via json_each.
export function buildTranslationRowsFromSource(
  mangaId: string,
  translations: SourceMangaTranslations,
  languages: string[]
): Array<{
  mangaId: string
  language: string
  title: string
  description: string | null
  altTitles: string
  tags: string | null
}> {
  return languages
    .map((lang) => {
      const title = translations.titles[lang]
      if (!title) return null

      const description = translations.descriptions[lang] ?? null

      const altTitles = JSON.stringify(translations.altTitles[lang] ?? [])

      const localizedTags = translations.tags[lang] ?? []
      const tagsJson = localizedTags.length > 0 ? JSON.stringify(localizedTags) : null

      return { mangaId, language: lang, title, description, altTitles, tags: tagsJson }
    })
    .filter((r): r is NonNullable<typeof r> => r !== null)
}

// Upsert translations for a manga, then drop rows for languages no longer configured.
// D1's local batch API rejects some Drizzle batch items (missing `sql`), so run
// statements sequentially instead of db.batch().
export async function refreshTranslationsFromSource(
  db: DrizzleD1Database,
  mangaId: string,
  translations: SourceMangaTranslations,
  languages: string[]
): Promise<{ upserted: number, removedLanguages: string[] }> {
  const rows = buildTranslationRowsFromSource(mangaId, translations, languages)
  if (languages.length === 0) {
    return { upserted: 0, removedLanguages: [] }
  }

  const CHUNK_SIZE = 9

  for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
    const chunk = rows.slice(i, i + CHUNK_SIZE)
    await db.insert(mangaTranslations)
      .values(chunk)
      .onConflictDoUpdate({
        target: [mangaTranslations.mangaId, mangaTranslations.language],
        set: {
          title: sql`excluded.title`,
          description: sql`excluded.description`,
          altTitles: sql`excluded.alt_titles`,
          tags: sql`excluded.tags`,
          updatedAt: new Date()
        }
      })
  }

  const presentLanguages = new Set(rows.map(r => r.language))
  const removedLanguages = languages.filter(l => !presentLanguages.has(l))

  await db.delete(mangaTranslations).where(
    and(
      eq(mangaTranslations.mangaId, mangaId),
      not(inArray(mangaTranslations.language, languages))
    )
  )

  return { upserted: rows.length, removedLanguages }
}
