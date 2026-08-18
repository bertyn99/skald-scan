import { beforeEach, describe, expect, it, vi } from 'vitest'
import { drizzle } from 'drizzle-orm/d1'

import {
  ensureMangaReadyForImport,
  mergeImportStubIntoOwner,
  resolveImportMangaId
} from '../services/resolve-manga-import'
import {
  findMangaIdByCanonicalMatchKey,
  findMangaIdByMangaDexId
} from '../queries/manga'
import { findSourceRowByProviderId } from '../queries/sources'

const { mockGet, mockInsert, mockUpdate, mockDelete } = vi.hoisted(() => ({
  mockGet: vi.fn(),
  mockInsert: vi.fn(),
  mockUpdate: vi.fn(),
  mockDelete: vi.fn()
}))

vi.mock('drizzle-orm/d1', () => ({
  drizzle: vi.fn().mockReturnValue({
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    get: mockGet,
    insert: mockInsert,
    update: mockUpdate,
    delete: mockDelete
  })
}))

vi.mock('../services/popularity/taxonomy-write', () => ({
  migrateEngagementOnMerge: vi.fn().mockResolvedValue(undefined)
}))

describe('resolve-manga-import', () => {
  const db = drizzle({} as D1Database)

  beforeEach(() => {
    mockGet.mockReset()
    mockInsert.mockReset()
    mockUpdate.mockReset()
    mockDelete.mockReset()

    mockInsert.mockReturnValue({
      values: vi.fn().mockResolvedValue(undefined)
    })
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined)
      })
    })
    mockDelete.mockReturnValue({
      where: vi.fn().mockResolvedValue(undefined)
    })
  })

  it('findSourceRowByProviderId returns the linked library manga', async () => {
    mockGet.mockResolvedValueOnce({ mangaId: 'lib-1' })

    const row = await findSourceRowByProviderId(db, 'mangahere', 'pandora_hearts')

    expect(row).toEqual({ mangaId: 'lib-1' })
  })

  it('resolveImportMangaId prefers libraryMangaId when provided', async () => {
    const mangaId = await resolveImportMangaId(db, {
      sourceId: 'mangahere',
      sourceMangaId: 'pandora_hearts',
      libraryMangaId: 'lib-prepared'
    })

    expect(mangaId).toBe('lib-prepared')
    expect(mockGet).not.toHaveBeenCalled()
  })

  it('resolveImportMangaId falls back to canonical match key', async () => {
    mockGet
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ id: 'lib-match' })

    const mangaId = await resolveImportMangaId(db, {
      sourceId: 'mangahere',
      sourceMangaId: 'pandora_hearts',
      canonicalMatchKey: 'pandorahearts'
    })

    expect(mangaId).toBe('lib-match')
  })

  it('findMangaIdByMangaDexId returns null when not found', async () => {
    mockGet.mockResolvedValueOnce(undefined)

    const mangaId = await findMangaIdByMangaDexId(db, 'missing')

    expect(mangaId).toBeNull()
  })

  it('findMangaIdByCanonicalMatchKey returns null for empty match key', async () => {
    const mangaId = await findMangaIdByCanonicalMatchKey(db, null)

    expect(mangaId).toBeNull()
    expect(mockGet).not.toHaveBeenCalled()
  })

  it('ensureMangaReadyForImport clears deletedAt on soft-deleted manga', async () => {
    mockGet.mockResolvedValueOnce({
      id: 'lib-deleted',
      deletedAt: new Date('2026-01-01')
    })

    await ensureMangaReadyForImport(db, 'lib-deleted', {
      title: 'Pandora Hearts',
      coverUrl: null,
      status: 'ongoing',
      sourceId: 'mangahere',
      sourceMangaId: 'pandora_hearts'
    })

    expect(mockUpdate).toHaveBeenCalled()
    expect(mockInsert).not.toHaveBeenCalled()
  })

  it('ensureMangaReadyForImport recreates a missing manga shell for orphan sources', async () => {
    mockGet.mockResolvedValueOnce(undefined)

    await ensureMangaReadyForImport(db, 'lib-orphan', {
      title: 'Pandora Hearts',
      coverUrl: 'https://example.com/cover.jpg',
      status: 'ongoing',
      sourceId: 'mangahere',
      sourceMangaId: 'pandora_hearts'
    })

    expect(mockInsert).toHaveBeenCalled()
  })

  it('mergeImportStubIntoOwner moves stub source row and deletes stub manga', async () => {
    mockGet
      .mockResolvedValueOnce({ id: 'stub-source' })
      .mockResolvedValueOnce(undefined)

    const merged = await mergeImportStubIntoOwner(db, 'stub-manga', 'owner-manga', 'mangahere')

    expect(merged).toBe(true)
    expect(mockUpdate).toHaveBeenCalled()
    expect(mockDelete).toHaveBeenCalledTimes(1)
  })

  it('mergeImportStubIntoOwner deletes duplicate stub source when owner already has source', async () => {
    mockGet
      .mockResolvedValueOnce({ id: 'stub-source' })
      .mockResolvedValueOnce({ id: 'owner-source' })

    const merged = await mergeImportStubIntoOwner(db, 'stub-manga', 'owner-manga', 'mangahere')

    expect(merged).toBe(true)
    expect(mockDelete).toHaveBeenCalledTimes(2)
  })

  it('mergeImportStubIntoOwner is a no-op when stub and owner are the same', async () => {
    const merged = await mergeImportStubIntoOwner(db, 'same-manga', 'same-manga', 'mangahere')

    expect(merged).toBe(false)
    expect(mockGet).not.toHaveBeenCalled()
    expect(mockDelete).not.toHaveBeenCalled()
  })
})
