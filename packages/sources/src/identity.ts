/**
 * Identity helpers for Import grouping and Enrichment.
 *
 * `foldMatchKey` must stay identical to `@skald-scan/shared` `normalizeMatchKey`.
 * The other helpers mirror shared `pickOriginalTitle` / `normalizeAuthorKey` /
 * `buildMetadataMatchKey` so this package stays standalone.
 */

import { foldMatchKey } from './match-score'

export { foldMatchKey }

const LANG_PRIORITY: Record<string, string[]> = {
  ja: ['ja', 'ko', 'zh'],
  ko: ['ko', 'ja', 'zh'],
  zh: ['zh', 'ja', 'ko']
}

const DEFAULT_PRIORITY = ['ja', 'ko', 'zh']

const ROMANIZATION_KEYS: Record<string, string[]> = {
  ja: ['ja-ro'],
  ko: ['ko-ro'],
  zh: ['zh-hans', 'zh-hant']
}

export function pickOriginalTitle(
  titles: Record<string, string>,
  hint?: string
): { title: string | null, lang: string | null } {
  const priority = hint ? (LANG_PRIORITY[hint] ?? DEFAULT_PRIORITY) : DEFAULT_PRIORITY

  for (const lang of priority) {
    if (titles[lang]) {
      return { title: titles[lang]!, lang }
    }
    for (const romanized of ROMANIZATION_KEYS[lang] ?? []) {
      if (titles[romanized]) {
        return { title: titles[romanized]!, lang: romanized }
      }
    }
  }

  const entries = Object.entries(titles)
  if (entries.length === 1) {
    return { title: entries[0]![1], lang: entries[0]![0] }
  }

  return { title: null, lang: null }
}

export function normalizeAuthorKey(author: string | null | undefined): string | null {
  if (!author) return null

  const cleaned = author
    .replace(/\([^)]*\)/g, '')
    .replace(/,/g, ' ')
    .trim()

  return foldMatchKey(cleaned)
}

export function buildMetadataMatchKey(
  author: string | null | undefined,
  startYear: number | null | undefined
): string | null {
  const authorKey = normalizeAuthorKey(author)
  const year = typeof startYear === 'number' && startYear > 0 ? startYear : null
  if (!authorKey || year == null) return null
  return `${authorKey}|${year}`
}
