import { DEFAULT_LANGUAGES, parseLanguageList } from '@skald-scan/shared'
import { createError, defineEventHandler } from 'h3'

import { listMangaSourceAdminRows } from '../../../queries/sources'
import { isIdentityTrustedSource, sourceDescriptor } from '../../../utils/sources'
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

function sameLangSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  const sortedA = [...a].sort()
  const sortedB = [...b].sort()
  return sortedA.every((lang, i) => lang === sortedB[i])
}

function resolveSourceLanguages(sourceId: string, raw: string | null): string[] {
  const sourceDefaults = [...(sourceDescriptor(sourceId)?.defaultLanguages ?? ['en'])]
  if (!raw) return sourceDefaults

  const parsed = parseLanguageList(safeJsonParse(raw))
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
  await requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const db = useDrizzle(event)
  const rows = await listMangaSourceAdminRows(db, mangaId)

  const sources = rows.map((row) => {
    const descriptor = sourceDescriptor(row.sourceId)
    const defaultLanguages = [...(descriptor?.defaultLanguages ?? ['en'])]
    const languages = resolveSourceLanguages(row.sourceId, row.languages)

    return {
      id: row.id,
      sourceId: row.sourceId,
      sourceName: descriptor?.name ?? row.sourceId,
      kind: descriptor?.kind ?? 'content',
      defaultLanguages,
      identityTrusted: isIdentityTrustedSource(row.sourceId),
      sourceMangaId: row.sourceMangaId,
      sourceUrl: row.sourceUrl,
      originalTitle: row.originalTitle,
      syncPriority: row.syncPriority,
      autoSyncEnabled: row.autoSyncEnabled,
      syncStatus: row.syncStatus,
      lastSyncedAt: toEpochMs(row.lastSyncedAt),
      lastError: row.lastError,
      remoteChapterCount: row.remoteChapterCount,
      languages,
      languagesOverride: !sameLangSet(languages, defaultLanguages),
      lastMetadataRefreshAt: toEpochMs(row.lastMetadataRefreshAt)
    }
  })

  return { sources }
})
