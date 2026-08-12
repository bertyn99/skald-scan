import {
  CategoryFacet,
  CollectionKind,
  ContentRating,
  inferContentRatingFromTags,
  mapSourceContentRating,
  mapTagsToCategories,
  maxContentRating,
  normalizeSourceSeed,
  originFormatFromLang,
  parseTagsJson,
  type SourcePopularity
} from '@skald-scan/shared'

import {
  deleteCollectionLinksForManga,
  deleteLikesForManga,
  insertCollectionLinkIgnoreConflict,
  insertLikeIgnoreConflict,
  listCollectionLinksForManga,
  listLikesForManga
} from '../../queries/engagement'
import {
  getSourceSeedRowsForMerge,
  type MangaFieldPatch,
  updateMangaFields
} from '../../queries/popularity'
import {
  deleteCategoriesForManga,
  getMangaTags,
  getTaxonomyBackfillRow,
  getTaxonomyImportRow,
  insertCategoryIgnoreConflict,
  listCategoriesForManga,
  listTranslationTagsForManga,
  replaceMangaCategories
} from '../../queries/taxonomy'
import type { DrizzleD1Database } from '../../utils/drizzle'
import { recomputeMangaPopularity } from './recompute-manga'

export type TaxonomyWriteInput = {
  tags?: string[] | null
  originFormat?: string | null
  isWebtoon?: boolean | null
  contentRating?: 'safe' | 'suggestive' | 'erotica' | 'pornographic' | 'mature' | null
  popularity?: SourcePopularity
  canonicalOriginalLang?: string | null
  sourceId?: string
}

export async function applyTaxonomyFromImport(
  db: DrizzleD1Database,
  mangaId: string,
  input: TaxonomyWriteInput
): Promise<void> {
  const row = await getTaxonomyImportRow(db, mangaId)
  if (!row) return

  const allTags = [...(input.tags ?? [])]
  const mapped = mapTagsToCategories(allTags)

  if (input.tags != null) {
    await replaceMangaCategories(
      db,
      mangaId,
      mapped.map(m => ({ facet: m.facet, category: m.category }))
    )
  }

  const updates: MangaFieldPatch = {}

  if (!row.originFormat) {
    const derived = input.originFormat
      ?? originFormatFromLang(input.canonicalOriginalLang ?? row.canonicalOriginalLang)
    if (derived) updates.originFormat = derived
  }

  if (!row.isWebtoon && input.isWebtoon === true) {
    updates.isWebtoon = true
  }

  const sourceRating = input.contentRating
    ? mapSourceContentRating(input.contentRating)
    : null
  const inferredRating = sourceRating
    ?? (allTags.length > 0 ? inferContentRatingFromTags(allTags) : ContentRating.General)
  const currentRating = (row.contentRating ?? ContentRating.General) as ContentRating
  updates.contentRating = maxContentRating(currentRating, inferredRating)

  if ((row.sourceSeedScore ?? 0) === 0 && input.sourceId && input.popularity) {
    const seed = normalizeSourceSeed(input.sourceId, input.popularity)
    if (seed > 0) {
      updates.sourceSeedScore = seed
      updates.sourceSeedSetAt = new Date()
    }
  }

  if (Object.keys(updates).length > 0) {
    await updateMangaFields(db, mangaId, updates)
  }

  await recomputeMangaPopularity(db, mangaId)
}

export async function loadAllTagsForManga(
  db: DrizzleD1Database,
  mangaId: string
): Promise<string[]> {
  const baseTags = await getMangaTags(db, mangaId)
  const translations = await listTranslationTagsForManga(db, mangaId)

  const tags = new Set<string>()
  for (const t of parseTagsJson(baseTags)) tags.add(t)
  for (const tr of translations) {
    for (const t of parseTagsJson(tr.tags)) tags.add(t)
  }
  return [...tags]
}

export async function backfillTaxonomyForManga(
  db: DrizzleD1Database,
  mangaId: string
): Promise<{ contentRatingChanged: boolean }> {
  const row = await getTaxonomyBackfillRow(db, mangaId)
  if (!row) return { contentRatingChanged: false }

  const tags = await loadAllTagsForManga(db, mangaId)
  const mapped = mapTagsToCategories(tags)

  await replaceMangaCategories(
    db,
    mangaId,
    mapped.map(m => ({ facet: m.facet, category: m.category }))
  )

  const updates: MangaFieldPatch = {}
  if (!row.originFormat) {
    const derived = originFormatFromLang(row.canonicalOriginalLang)
    if (derived) updates.originFormat = derived
  }

  const inferred = inferContentRatingFromTags(tags)
  const current = (row.contentRating ?? ContentRating.General) as ContentRating
  const next = maxContentRating(current, inferred)
  const contentRatingChanged = next !== current
  if (contentRatingChanged) updates.contentRating = next

  if (Object.keys(updates).length > 0) {
    await updateMangaFields(db, mangaId, updates)
  }

  return { contentRatingChanged }
}

export async function migrateEngagementOnMerge(
  db: DrizzleD1Database,
  stubMangaId: string,
  ownerMangaId: string
): Promise<void> {
  const { stubRow, ownerRow } = await getSourceSeedRowsForMerge(db, stubMangaId, ownerMangaId)

  if (stubRow && ownerRow) {
    const seedUpdates: MangaFieldPatch = {}
    if ((ownerRow.sourceSeedScore ?? 0) === 0 && (stubRow.sourceSeedScore ?? 0) > 0) {
      seedUpdates.sourceSeedScore = stubRow.sourceSeedScore
      seedUpdates.sourceSeedSetAt = stubRow.sourceSeedSetAt
    }
    if (ownerRow.sourceSeedOverride == null && stubRow.sourceSeedOverride != null) {
      seedUpdates.sourceSeedOverride = stubRow.sourceSeedOverride
    }
    if (Object.keys(seedUpdates).length > 0) {
      await updateMangaFields(db, ownerMangaId, seedUpdates)
    }
  }

  const stubLikes = await listLikesForManga(db, stubMangaId)
  for (const like of stubLikes) {
    await insertLikeIgnoreConflict(db, {
      userId: like.userId,
      mangaId: ownerMangaId,
      createdAt: like.createdAt
    })
  }
  await deleteLikesForManga(db, stubMangaId)

  const stubLibraryLinks = await listCollectionLinksForManga(db, stubMangaId)
  for (const link of stubLibraryLinks) {
    await insertCollectionLinkIgnoreConflict(db, {
      collectionId: link.collectionId,
      mangaId: ownerMangaId,
      addedAt: link.addedAt ?? new Date()
    })
  }
  await deleteCollectionLinksForManga(db, stubMangaId)

  const stubCategories = await listCategoriesForManga(db, stubMangaId)
  for (const cat of stubCategories) {
    await insertCategoryIgnoreConflict(db, {
      mangaId: ownerMangaId,
      facet: cat.facet,
      category: cat.category
    })
  }
  await deleteCategoriesForManga(db, stubMangaId)

  await recomputeMangaPopularity(db, ownerMangaId)
}

export { CategoryFacet, CollectionKind }
