import { beforeEach, describe, expect, it, vi } from 'vitest'
import { drizzle } from 'drizzle-orm/d1'

import { MangaStatus, mangaSources } from '@skald-scan/shared'

import { prepareMangaImport } from '../services/prepare-manga-import'

const {
  mockFindSourceRowByProviderId,
  mockFindMangaIdByMangaDexId,
  mockFindMangaIdByCanonicalMatchKey,
  mockFindSourceRowOnManga,
  mockInsert,
  mockUpdate
} = vi.hoisted(() => ({
  mockFindSourceRowByProviderId: vi.fn(),
  mockFindMangaIdByMangaDexId: vi.fn(),
  mockFindMangaIdByCanonicalMatchKey: vi.fn(),
  mockFindSourceRowOnManga: vi.fn(),
  mockInsert: vi.fn(),
  mockUpdate: vi.fn()
}))

vi.mock('../services/resolve-manga-import', () => ({
  ensureMangaReadyForImport: vi.fn().mockResolvedValue(undefined)
}))

vi.mock('../queries/sources', () => ({
  findSourceRowByProviderId: mockFindSourceRowByProviderId,
  findSourceRowOnManga: mockFindSourceRowOnManga
}))

vi.mock('../queries/manga', () => ({
  findMangaIdByMangaDexId: mockFindMangaIdByMangaDexId,
  findMangaIdByCanonicalMatchKey: mockFindMangaIdByCanonicalMatchKey
}))

vi.mock('../utils/nitro-cache', () => ({
  invalidateCatalogListCache: vi.fn().mockResolvedValue(undefined)
}))

vi.mock('../utils/import-languages', () => ({
  resolveFirstImportLanguages: vi.fn((sourceId: string) => (
    sourceId === 'japscan' ? ['fr'] : sourceId === 'olympusxyz' ? ['es'] : ['en']
  ))
}))

vi.mock('drizzle-orm/d1', () => ({
  drizzle: vi.fn().mockReturnValue({
    insert: mockInsert,
    update: mockUpdate
  })
}))

describe('prepareMangaImport', () => {
  const db = drizzle({} as D1Database)

  beforeEach(() => {
    vi.clearAllMocks()
    mockFindSourceRowByProviderId.mockResolvedValue(undefined)
    mockFindMangaIdByMangaDexId.mockResolvedValue(null)
    mockFindMangaIdByCanonicalMatchKey.mockResolvedValue(null)
    mockFindSourceRowOnManga.mockResolvedValue(undefined)

    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue(undefined)
      })
    })

    mockInsert.mockReturnValue({
      values: vi.fn().mockResolvedValue(undefined)
    })
  })

  it('returns an existing library manga for the same provider row', async () => {
    mockFindSourceRowByProviderId.mockResolvedValueOnce({ mangaId: 'lib-1' })

    const result = await prepareMangaImport(db, {
      sourceId: 'mangahere',
      sourceMangaId: 'pandora_hearts',
      title: 'Pandora Hearts'
    })

    expect(result).toEqual({ mangaId: 'lib-1', created: false })
    expect(mockInsert).not.toHaveBeenCalled()
  })

  it('creates a stub library manga for a new provider row', async () => {
    const result = await prepareMangaImport(db, {
      sourceId: 'mangahere',
      sourceMangaId: 'pandora_hearts',
      title: 'Pandora Hearts',
      coverUrl: 'https://example.com/cover.jpg',
      status: MangaStatus.Completed
    })

    expect(result.created).toBe(true)
    expect(result.mangaId).toEqual(expect.any(String))
    expect(mockInsert).toHaveBeenCalledTimes(2)
  })

  it('persists English-only languages on first MangaDex import', async () => {
    const values = vi.fn().mockResolvedValue(undefined)
    mockInsert.mockReturnValue({ values })

    await prepareMangaImport(db, {
      sourceId: 'mangadex',
      sourceMangaId: 'md-1',
      title: 'Blue Lock'
    })

    const sourceValues = values.mock.calls
      .map(call => call[0] as Record<string, unknown>)
      .find(row => row && 'languages' in row)

    expect(sourceValues?.languages).toBe(JSON.stringify(['en']))
  })

  it('persists the source locale on first JapScan import', async () => {
    const values = vi.fn().mockResolvedValue(undefined)
    mockInsert.mockReturnValue({ values })

    await prepareMangaImport(db, {
      sourceId: 'japscan',
      sourceMangaId: 'js-1',
      title: 'One Piece'
    })

    const sourceValues = values.mock.calls
      .map(call => call[0] as Record<string, unknown>)
      .find(row => row && 'languages' in row)

    expect(sourceValues?.languages).toBe(JSON.stringify(['fr']))
  })

  it('reuses an existing MangaDex manga row without creating a duplicate source', async () => {
    mockFindMangaIdByMangaDexId.mockResolvedValueOnce('lib-md')
    mockFindSourceRowOnManga.mockResolvedValueOnce({ id: 'source-row-1' })

    const result = await prepareMangaImport(db, {
      sourceId: 'mangadex',
      sourceMangaId: 'md-1',
      title: 'Chainsaw Man'
    })

    expect(result).toEqual({ mangaId: 'lib-md', created: false })
    expect(mockUpdate).toHaveBeenCalled()
    expect(mockInsert).not.toHaveBeenCalled()
  })

  it('reuses an existing manga matched by canonical match key', async () => {
    mockFindMangaIdByCanonicalMatchKey.mockResolvedValueOnce('lib-match')

    const result = await prepareMangaImport(db, {
      sourceId: 'mangahere',
      sourceMangaId: 'pandora_hearts',
      title: 'Pandora Hearts'
    })

    expect(result).toEqual({ mangaId: 'lib-match', created: false })
    expect(mockInsert).toHaveBeenCalledTimes(1)
    expect(mockInsert).toHaveBeenCalledWith(mangaSources)
  })
})
