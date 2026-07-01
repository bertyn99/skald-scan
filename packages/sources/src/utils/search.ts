import type { LocaleTitles, SourceSearchResult } from '../types'

export const DEFAULT_SEARCH_LOCALE = 'en'

/** Build a single-locale title map from a display title. */
export function localeTitlesFrom(title: string, lang = DEFAULT_SEARCH_LOCALE): LocaleTitles {
  const trimmed = title.trim()
  return trimmed.length > 0 ? { [lang]: trimmed } : {}
}

/** Merge locale title maps, skipping empty values. */
export function mergeLocaleTitles(...maps: Array<LocaleTitles | undefined>): LocaleTitles {
  const out: LocaleTitles = {}
  for (const map of maps) {
    if (!map) continue
    for (const [lang, value] of Object.entries(map)) {
      const trimmed = value.trim()
      if (trimmed.length > 0) {
        out[lang] = trimmed
      }
    }
  }
  return out
}

/**
 * Ensure every search result carries `localeTitles` for downstream matching.
 * Preserves provider-supplied maps (MangaDex, AniList, ComicK, etc.).
 */
export function withLocaleTitles(
  result: SourceSearchResult,
  defaultLang = DEFAULT_SEARCH_LOCALE
): SourceSearchResult {
  if (result.localeTitles && Object.keys(result.localeTitles).length > 0) {
    return result
  }

  const localeTitles = localeTitlesFrom(result.title, defaultLang)
  if (Object.keys(localeTitles).length === 0) {
    return result
  }

  return { ...result, localeTitles }
}

/** Normalize a batch of search results before returning from `searchManga`. */
export function finalizeSearchResults(
  results: SourceSearchResult[],
  defaultLang = DEFAULT_SEARCH_LOCALE
): SourceSearchResult[] {
  return results.map(result => withLocaleTitles(result, defaultLang))
}
