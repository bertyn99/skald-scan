import { Language } from '@skald-scan/shared'
import type { SourceManga } from '@skald-scan/sources'

import {
  getMangaTranslation,
  listTranslationDescriptions,
  updateLiveMangaCredits
} from '../queries/manga'
import { findHighestPrioritySourceIds } from '../queries/sources'
import type { useDrizzle } from './drizzle'
import { getSources } from './sources'
import { logger } from './logger'

type DrizzleDb = ReturnType<typeof useDrizzle>

export type ResolvedMangaDescription = {
  description: string | null
  author: string | null
  artist: string | null
  source: 'canonical' | 'translation' | 'remote' | null
}

function pickDescriptionFromSourceManga(sourceManga: SourceManga): string | null {
  const direct = sourceManga.description?.trim()
  if (direct) return direct

  for (const lang of [Language.En, Language.Ja, Language.Ko, Language.Fr, Language.Es]) {
    const text = sourceManga.translations.descriptions[lang]?.trim()
    if (text) return text
  }

  return Object.values(sourceManga.translations.descriptions)
    .map(text => text?.trim())
    .find(Boolean) ?? null
}

/**
 * Resolve synopsis / credits for display.
 * Order: canonical manga row → requested translation → any translation → live primary source.
 */
export async function resolveMangaDescription(
  db: DrizzleDb,
  mangaId: string,
  requestedLang: string,
  canonical: {
    description: string | null
    author: string | null
    artist: string | null
  }
): Promise<ResolvedMangaDescription> {
  if (canonical.description?.trim()) {
    return {
      description: canonical.description,
      author: canonical.author,
      artist: canonical.artist,
      source: 'canonical'
    }
  }

  const requestedTranslation = await getMangaTranslation(db, mangaId, requestedLang)

  if (requestedTranslation?.description?.trim()) {
    return {
      description: requestedTranslation.description,
      author: canonical.author,
      artist: canonical.artist,
      source: 'translation'
    }
  }

  const anyTranslation = await listTranslationDescriptions(db, mangaId)

  const fallbackTranslation = anyTranslation.find(row => row.description?.trim())
  if (fallbackTranslation?.description?.trim()) {
    return {
      description: fallbackTranslation.description,
      author: canonical.author,
      artist: canonical.artist,
      source: 'translation'
    }
  }

  const sourceRow = await findHighestPrioritySourceIds(db, mangaId)

  if (!sourceRow) {
    return {
      description: null,
      author: canonical.author,
      artist: canonical.artist,
      source: null
    }
  }

  try {
    const sourceManga = await getSources().listing({
      sourceId: sourceRow.sourceId,
      listingId: sourceRow.sourceMangaId
    }).manga()
    const description = pickDescriptionFromSourceManga(sourceManga)

    return {
      description,
      author: canonical.author?.trim() ? canonical.author : sourceManga.author,
      artist: canonical.artist?.trim() ? canonical.artist : sourceManga.artist,
      source: description || sourceManga.author || sourceManga.artist ? 'remote' : null
    }
  } catch (error) {
    logger.warn('Failed to resolve remote synopsis', {
      mangaId,
      sourceId: sourceRow.sourceId,
      error: String(error)
    })
    return {
      description: null,
      author: canonical.author,
      artist: canonical.artist,
      source: null
    }
  }
}

/**
 * Best-effort persist of resolved synopsis into the canonical manga row.
 * Never throws — FTS corruption in local dev should not break reads.
 */
export async function backfillMangaDescription(
  db: DrizzleDb,
  mangaId: string,
  resolved: ResolvedMangaDescription
): Promise<boolean> {
  if (!resolved.description?.trim() && !resolved.author?.trim() && !resolved.artist?.trim()) {
    return false
  }

  const patch: {
    description?: string
    author?: string
    artist?: string
    updatedAt: Date
  } = { updatedAt: new Date() }

  if (resolved.description?.trim()) patch.description = resolved.description.trim()
  if (resolved.author?.trim()) patch.author = resolved.author.trim()
  if (resolved.artist?.trim()) patch.artist = resolved.artist.trim()

  try {
    await updateLiveMangaCredits(db, mangaId, patch)
    return true
  } catch (error) {
    logger.warn('Could not persist synopsis backfill (local D1 FTS may be corrupt)', {
      mangaId,
      error: String(error)
    })
    return false
  }
}
