/**
 * Cross-source identity matching utilities.
 *
 * These functions normalize manga titles so the same series from different
 * providers (MangaDex, AsuraScans, WeebCentral, etc.) can be matched by
 * their original-language title -- Japanese for manga, Korean for manhwa,
 * Chinese for manhua.
 *
 * The matchKey is a normalized form (NFKC + lowercase + strip punctuation)
 * computed once at import time and stored in the `mangaSources.matchKey`
 * and `manga.canonicalMatchKey` columns.
 *
 * Fallback identity scoring in `@skald-scan/sources` (`foldMatchKey`) must
 * stay identical — sources tests lock the pair.
 */

/**
 * Normalize a title into a match key for cross-source identity matching.
 *
 * Steps:
 * 1. NFKC unicode normalization (compatibility decomposition)
 * 2. Lowercase
 * 3. Strip all whitespace, punctuation, and symbols
 * 4. Strip common volume/edition markers (vol, volume, edition, official, unofficial)
 *
 * Returns null if input is null/empty/whitespace-only.
 */
export function normalizeMatchKey(title: string | null | undefined): string | null {
  if (!title) return null

  const normalized = title
    .normalize('NFKC')
    .toLowerCase()
    // Strip common volume/edition markers before collapsing whitespace
    .replace(/\b(?:volume|vol\.?|edition|unofficial|official)\s*\d*\b/gi, '')
    // Strip all whitespace, punctuation, and symbols (Unicode-aware)
    .replace(/[\s\p{P}\p{S}]/gu, '')
    .trim()

  return normalized.length > 0 ? normalized : null
}

/**
 * Priority order for picking the "original language" title.
 * Manga -> Japanese, Manhwa -> Korean, Manhua -> Chinese.
 */
const LANG_PRIORITY: Record<string, string[]> = {
  ja: ['ja', 'ko', 'zh'],
  ko: ['ko', 'ja', 'zh'],
  zh: ['zh', 'ja', 'ko']
}

const DEFAULT_PRIORITY = ['ja', 'ko', 'zh']

/** Romanized locale keys checked when the native script key is absent. */
const ROMANIZATION_KEYS: Record<string, string[]> = {
  ja: ['ja-ro'],
  ko: ['ko-ro'],
  zh: ['zh-hans', 'zh-hant']
}

/**
 * Pick the original-language title from a per-locale titles map.
 *
 * Given a `Record<locale, title>` (e.g. `{ en: "Solo Leveling", ko: "..." }`),
 * returns the most "original" title available.
 *
 * Priority: if `hint` is provided ('ja', 'ko', or 'zh'), that language gets
 * priority. Otherwise, Japanese > Korean > Chinese. Falls back to romanized
 * variants (`ja-ro`, `ko-ro`) before the next script. Falls back to the single
 * entry if there's only one, or null if nothing matches.
 */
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

  // Fallback: if there's exactly one entry, use it.
  const entries = Object.entries(titles)
  if (entries.length === 1) {
    return { title: entries[0]![1], lang: entries[0]![0] }
  }

  return { title: null, lang: null }
}

/**
 * Normalize an author/creator name for metadata matching.
 * Strips parenthetical roles and common honorific noise.
 */
export function normalizeAuthorKey(author: string | null | undefined): string | null {
  if (!author) return null

  const cleaned = author
    .replace(/\([^)]*\)/g, '')
    .replace(/,/g, ' ')
    .trim()

  return normalizeMatchKey(cleaned)
}

/**
 * Build a cross-source metadata match key from author + debut year.
 * Both fields are required — year alone is too weak (many series share a year).
 */
export function buildMetadataMatchKey(
  author: string | null | undefined,
  startYear: number | null | undefined
): string | null {
  const authorKey = normalizeAuthorKey(author)
  const year = typeof startYear === 'number' && startYear > 0 ? startYear : null
  if (!authorKey || year == null) return null
  return `${authorKey}|${year}`
}
