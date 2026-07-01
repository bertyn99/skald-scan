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
    // Strip all whitespace, punctuation, and symbols (Unicode-aware)
    .replace(/[\s\p{P}\p{S}]/gu, '')
    // Strip common volume/edition markers
    .replace(/(vol|volume|edition|official|unofficial)\d*/gi, '')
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

/**
 * Pick the original-language title from a per-locale titles map.
 *
 * Given a `Record<locale, title>` (e.g. `{ en: "Solo Leveling", ko: "..." }`),
 * returns the most "original" title available.
 *
 * Priority: if `hint` is provided ('ja', 'ko', or 'zh'), that language gets
 * priority. Otherwise, Japanese > Korean > Chinese. Falls back to the single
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
  }

  // Fallback: if there's exactly one entry, use it.
  const entries = Object.entries(titles)
  if (entries.length === 1) {
    return { title: entries[0]![1], lang: entries[0]![0] }
  }

  return { title: null, lang: null }
}
