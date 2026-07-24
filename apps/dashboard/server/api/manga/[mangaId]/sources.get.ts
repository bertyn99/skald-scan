import { DEFAULT_LANGUAGES, defaultLanguagesForSource, mangaSources, parseLanguageList } from '@skald-scan/shared'
import { BUILTIN_SOURCES, createDefaultRegistry } from '@skald-scan/sources'
import { asc, eq } from 'drizzle-orm'
import { createError, defineEventHandler } from 'h3'

import { useDrizzle, readEventParam, requireAdminRole } from '../../../utils/storage'

function safeJsonParse(raw: string | null | undefined): unknown {
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

function toEpochMs(val: unknown): number | null {
  if (val instanceof Date) return val.getTime()
  if (typeof val === 'number') return val
  return null
}

function sameLangSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false
  const sortedA = [...a].sort()
  const sortedB = [...b].sort()
  return sortedA.every((lang, i) => lang === sortedB[i])
}

function resolveSourceLanguages(sourceId: string, raw: string | null): string[] {
  const sourceDefaults = defaultLanguagesForSource(sourceId)
  if (!raw) return sourceDefaults

  const parsed = parseLanguageList(safeJsonParse(raw))
  // Heal EN-only scrapers that inherited DEFAULT_LANGUAGES [en,fr,es,pt] at link time.
  if (
    sourceDefaults.length === 1
    && sourceDefaults[0] === 'en'
    && sameLangSet(parsed, DEFAULT_LANGUAGES)
  ) {
    return sourceDefaults
  }
  return parsed
}

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const db = useDrizzle(event)

  const rows = await db.select({
    id: mangaSources.id,
    sourceId: mangaSources.sourceId,
    sourceMangaId: mangaSources.sourceMangaId,
    sourceUrl: mangaSources.sourceUrl,
    originalTitle: mangaSources.originalTitle,
    syncPriority: mangaSources.syncPriority,
    autoSyncEnabled: mangaSources.autoSyncEnabled,
    syncStatus: mangaSources.syncStatus,
    lastSyncedAt: mangaSources.lastSyncedAt,
    lastError: mangaSources.lastError,
    remoteChapterCount: mangaSources.remoteChapterCount,
    languages: mangaSources.languages,
    lastMetadataRefreshAt: mangaSources.lastMetadataRefreshAt
  })
    .from(mangaSources)
    .where(eq(mangaSources.mangaId, mangaId))
    .orderBy(asc(mangaSources.syncPriority))
    .all()

  const registry = createDefaultRegistry(BUILTIN_SOURCES)

  const sources = rows.map(row => ({
    id: row.id,
    sourceId: row.sourceId,
    sourceName: registry.get(row.sourceId)?.name ?? row.sourceId,
    sourceMangaId: row.sourceMangaId,
    sourceUrl: row.sourceUrl,
    originalTitle: row.originalTitle,
    syncPriority: row.syncPriority,
    autoSyncEnabled: row.autoSyncEnabled,
    syncStatus: row.syncStatus,
    lastSyncedAt: toEpochMs(row.lastSyncedAt),
    lastError: row.lastError,
    remoteChapterCount: row.remoteChapterCount,
    languages: resolveSourceLanguages(row.sourceId, row.languages),
    lastMetadataRefreshAt: toEpochMs(row.lastMetadataRefreshAt)
  }))

  return { sources }
})
