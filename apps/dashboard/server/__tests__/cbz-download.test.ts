import { unzipSync } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import downloadHandler from '../api/manga/[mangaId]/chapters/[chapterId]/download.get'
import type { StorageBucketBinding } from '../utils/storage'

/**
 * CBZ download endpoint tests.
 *
 * Verifies the streaming ZIP writer produces a valid CBZ archive:
 *  - Correct ZIP structure parseable by a standard decompressor (fflate).
 *  - Sequential zero-padded filenames (001.webp, 002.webp, ...).
 *  - Correct file count matching the page records from D1.
 *  - Content-Type and Content-Disposition headers.
 *  - Graceful 404 when no pages exist.
 *  - Graceful 404 when pages exist in D1 but R2 objects are missing.
 *
 * The handler streams a ReadableStream — tests consume it via `new Response(stream).arrayBuffer()`
 * then parse the resulting bytes with `unzipSync` (already a dashboard dependency).
 */

// CRC32 validation is implicit: unzipSync throws if CRC doesn't match, so a
// successful decompression proves the CRC32 writer is correct.

describe('CBZ download endpoint', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('streams a valid CBZ with sequential zero-padded page names', async () => {
    const pageBodies = [
      new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x01]), // "RIFF" + byte (webp magic)
      new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x02]),
      new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x03])
    ]

    const db = createDatabaseBinding([
      { firstResult: { id: 'm1' } }, // assertMangaReadable
      { firstResult: { id: 'c1' } }, // assertChapterReadable
      {
        allResult: {
          results: [
            { pageNumber: 1, r2Key: 'manga/m1/chapters/c1/pages/1.webp' },
            { pageNumber: 2, r2Key: 'manga/m1/chapters/c1/pages/2.webp' },
            { pageNumber: 3, r2Key: 'manga/m1/chapters/c1/pages/3.webp' }
          ]
        }
      }
    ])

    const storage = createStorageBinding({
      get: vi.fn().mockImplementation((key: string) => {
        const match = key.match(/pages\/(\d+)\.webp$/)
        const idx = match ? Number.parseInt(match[1], 10) - 1 : -1
        if (idx < 0 || idx >= pageBodies.length) return Promise.resolve(null)
        return Promise.resolve({
          body: new Response(pageBodies[idx]).body,
          httpMetadata: { contentType: 'image/webp' }
        })
      })
    })

    const event = createEvent<Parameters<typeof downloadHandler>[0]>({
      env: { DB: db, STORAGE: storage },
      params: { mangaId: 'm1', chapterId: 'c1' }
    })

    const response = await downloadHandler(event)
    expect(response).toBeInstanceOf(Response)
    expect(response.headers.get('Content-Type')).toBe('application/vnd.comicbook+zip')
    expect(response.headers.get('Content-Disposition')).toBe('attachment; filename="c1.cbz"')

    const zipBytes = new Uint8Array(await response.arrayBuffer())
    const files = unzipSync(zipBytes)

    const sortedNames = Object.keys(files).sort()
    expect(sortedNames).toEqual(['001.webp', '002.webp', '003.webp'])

    expect(files['001.webp']).toEqual(pageBodies[0])
    expect(files['002.webp']).toEqual(pageBodies[1])
    expect(files['003.webp']).toEqual(pageBodies[2])
  })

  it('handles single-page chapters', async () => {
    const db = createDatabaseBinding([
      { firstResult: { id: 'm1' } }, // assertMangaReadable
      { firstResult: { id: 'c1' } }, // assertChapterReadable
      {
        allResult: {
          results: [
            { pageNumber: 1, r2Key: 'manga/m1/chapters/c1/pages/1.webp' }
          ]
        }
      }
    ])

    const storage = createStorageBinding({
      get: vi.fn().mockResolvedValue({
        body: new Response(new Uint8Array([0xab, 0xcd])).body,
        httpMetadata: { contentType: 'image/webp' }
      })
    })

    const event = createEvent<Parameters<typeof downloadHandler>[0]>({
      env: { DB: db, STORAGE: storage },
      params: { mangaId: 'm1', chapterId: 'c1' }
    })

    const response = await downloadHandler(event)
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()))

    expect(Object.keys(files)).toEqual(['001.webp'])
    expect(files['001.webp']).toEqual(new Uint8Array([0xab, 0xcd]))
  })

  it('zero-pads filenames to 3 digits for chapters with 10+ pages', async () => {
    const pageRecords = Array.from({ length: 12 }, (_, i) => ({
      pageNumber: i + 1,
      r2Key: `manga/m1/chapters/c1/pages/${i + 1}.webp`
    }))

    const db = createDatabaseBinding([
      { firstResult: { id: 'm1' } }, // assertMangaReadable
      { firstResult: { id: 'c1' } }, // assertChapterReadable
      { allResult: { results: pageRecords } }
    ])

    const storage = createStorageBinding({
      get: vi.fn().mockImplementation(() =>
        Promise.resolve({
          body: new Response(new Uint8Array([0xff])).body,
          httpMetadata: { contentType: 'image/webp' }
        })
      )
    })

    const event = createEvent<Parameters<typeof downloadHandler>[0]>({
      env: { DB: db, STORAGE: storage },
      params: { mangaId: 'm1', chapterId: 'c1' }
    })

    const response = await downloadHandler(event)
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()))
    const names = Object.keys(files).sort()

    expect(names).toEqual([
      '001.webp', '002.webp', '003.webp', '004.webp', '005.webp', '006.webp',
      '007.webp', '008.webp', '009.webp', '010.webp', '011.webp', '012.webp'
    ])
    expect(Object.keys(files)).toHaveLength(12)
  })

  it('falls back to computed R2 key when r2Key is null', async () => {
    const db = createDatabaseBinding([
      { firstResult: { id: 'm1' } }, // assertMangaReadable
      { firstResult: { id: 'c1' } }, // assertChapterReadable
      {
        allResult: {
          results: [
            { pageNumber: 5, r2Key: null }
          ]
        }
      }
    ])

    const storage = createStorageBinding({
      get: vi.fn().mockImplementation((key: string) => {
        // The handler should compute manga/m1/chapters/c1/pages/5.webp
        expect(key).toBe('manga/m1/chapters/c1/pages/5.webp')
        return Promise.resolve({
          body: new Response(new Uint8Array([0x42])).body,
          httpMetadata: { contentType: 'image/webp' }
        })
      })
    })

    const event = createEvent<Parameters<typeof downloadHandler>[0]>({
      env: { DB: db, STORAGE: storage },
      params: { mangaId: 'm1', chapterId: 'c1' }
    })

    const response = await downloadHandler(event)
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()))

    expect(Object.keys(files)).toEqual(['005.webp'])
  })

  it('returns 404 when chapter has no pages', async () => {
    const db = createDatabaseBinding([
      { firstResult: { id: 'm1' } }, // assertMangaReadable
      { firstResult: { id: 'c-empty' } }, // assertChapterReadable
      { allResult: { results: [] } }
    ])

    const event = createEvent<Parameters<typeof downloadHandler>[0]>({
      env: { DB: db, STORAGE: createStorageBinding() },
      params: { mangaId: 'm1', chapterId: 'c-empty' }
    })

    await expect(downloadHandler(event)).rejects.toMatchObject({
      statusCode: 404,
      statusMessage: 'No pages found for this chapter'
    })
  })

  it('returns 404 when all R2 objects are missing', async () => {
    const db = createDatabaseBinding([
      { firstResult: { id: 'm1' } }, // assertMangaReadable
      { firstResult: { id: 'c1' } }, // assertChapterReadable
      {
        allResult: {
          results: [
            { pageNumber: 1, r2Key: 'manga/m1/chapters/c1/pages/1.webp' },
            { pageNumber: 2, r2Key: 'manga/m1/chapters/c1/pages/2.webp' }
          ]
        }
      }
    ])

    const storage = createStorageBinding({
      get: vi.fn().mockResolvedValue(null)
    })

    const event = createEvent<Parameters<typeof downloadHandler>[0]>({
      env: { DB: db, STORAGE: storage },
      params: { mangaId: 'm1', chapterId: 'c1' }
    })

    // The 404 fires inside the ReadableStream, so the handler resolves
    // with a Response but stream consumption rejects.
    const response = await downloadHandler(event)
    await expect(response.arrayBuffer()).rejects.toThrow('No page images could be loaded')
  })

  it('skips missing R2 objects but includes the rest', async () => {
    const db = createDatabaseBinding([
      { firstResult: { id: 'm1' } }, // assertMangaReadable
      { firstResult: { id: 'c1' } }, // assertChapterReadable
      {
        allResult: {
          results: [
            { pageNumber: 1, r2Key: 'manga/m1/chapters/c1/pages/1.webp' },
            { pageNumber: 2, r2Key: 'manga/m1/chapters/c1/pages/2.webp' },
            { pageNumber: 3, r2Key: 'manga/m1/chapters/c1/pages/3.webp' }
          ]
        }
      }
    ])

    const storage = createStorageBinding({
      get: vi.fn().mockImplementation((key: string) => {
        // Page 2 is missing from R2
        if (key.includes('/pages/2.webp')) return Promise.resolve(null)
        return Promise.resolve({
          body: new Response(new Uint8Array([0xaa])).body,
          httpMetadata: { contentType: 'image/webp' }
        })
      })
    })

    const event = createEvent<Parameters<typeof downloadHandler>[0]>({
      env: { DB: db, STORAGE: storage },
      params: { mangaId: 'm1', chapterId: 'c1' }
    })

    const response = await downloadHandler(event)
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()))

    // Pages 1 and 3 are included; page 2 was skipped
    const names = Object.keys(files).sort()
    expect(names).toEqual(['001.webp', '003.webp'])
    expect(Object.keys(files)).toHaveLength(2)
  })

  it('returns 404 when chapterId does not belong to mangaId', async () => {
    const storage = createStorageBinding({
      get: vi.fn()
    })
    const db = createDatabaseBinding([
      { firstResult: { id: 'm1' } },
      { firstResult: null }
    ])

    const event = createEvent<Parameters<typeof downloadHandler>[0]>({
      env: { DB: db, STORAGE: storage },
      params: { mangaId: 'm1', chapterId: 'chapter-from-other-manga' }
    })

    await expect(downloadHandler(event)).rejects.toMatchObject({
      statusCode: 404,
      statusMessage: 'Chapter not found'
    })
    expect(storage.get).not.toHaveBeenCalled()
  })

  it('returns 404 when the Chapter is not Available', async () => {
    const storage = createStorageBinding({
      get: vi.fn()
    })
    const db = createDatabaseBinding([
      { firstResult: { id: 'm1' } },
      { firstResult: null }
    ])

    const event = createEvent<Parameters<typeof downloadHandler>[0]>({
      env: { DB: db, STORAGE: storage },
      params: { mangaId: 'm1', chapterId: 'pending-1' }
    })

    await expect(downloadHandler(event)).rejects.toMatchObject({
      statusCode: 404,
      statusMessage: 'Chapter not found'
    })
    expect(storage.get).not.toHaveBeenCalled()
  })

  it('returns 400 when mangaId or chapterId is missing', async () => {
    const event = createEvent<Parameters<typeof downloadHandler>[0]>({
      env: { DB: createDatabaseBinding([]), STORAGE: createStorageBinding() },
      params: { mangaId: undefined, chapterId: 'c1' }
    })

    await expect(downloadHandler(event)).rejects.toMatchObject({
      statusCode: 400
    })
  })
})

// --- Test fixtures (following the pattern from storage.test.ts) ---

type MockPrepared = {
  onBind?: (args: unknown[]) => void
  allResult?: { results: Record<string, unknown>[] }
  firstResult?: Record<string, unknown> | null
  runResult?: unknown
}

type EventFixture = {
  auth?: boolean
  env?: Record<string, unknown>
  body?: unknown
  params?: Record<string, string | undefined>
  query?: Record<string, unknown>
}

const buildRawResult = (statement: MockPrepared): unknown[][] => {
  if (statement.allResult) {
    return statement.allResult.results.map(Object.values)
  }
  if (statement.firstResult) {
    return [Object.values(statement.firstResult)]
  }
  return []
}

const createDatabaseBinding = (statements: MockPrepared[]) => {
  return {
    prepare: vi.fn().mockImplementation(() => {
      const statement = statements.shift()

      if (!statement) {
        throw new Error('Unexpected prepare call')
      }

      return {
        bind: (...args: unknown[]) => {
          statement.onBind?.(args)

          return {
            all: vi.fn().mockResolvedValue(statement.allResult ?? { results: [] }),
            first: vi.fn().mockResolvedValue(statement.firstResult ?? null),
            run: vi.fn().mockResolvedValue(statement.runResult ?? { success: true }),
            raw: vi.fn().mockResolvedValue(buildRawResult(statement))
          }
        }
      }
    })
  }
}

const createStorageBinding = (
  overrides: Partial<StorageBucketBinding> = {}
): StorageBucketBinding => ({
  put: vi.fn().mockResolvedValue(undefined),
  get: vi.fn().mockResolvedValue(null),
  ...overrides
})

const createEvent = <T>(fixture: EventFixture): T => {
  const eventObject = {
    node: {
      res: {
        statusCode: 200,
        setHeader: vi.fn(),
        getHeader: vi.fn()
      }
    },
    context: {
      cloudflare: {
        env: {
          DB: createDatabaseBinding([]),
          STORAGE: createStorageBinding(),
          SYNC_QUEUE: {
            send: vi.fn().mockResolvedValue(undefined)
          },
          ...fixture.env
        }
      },
      authSession: fixture.auth
        ? { session: { id: 'session-1' }, user: { id: 'user-1', role: 'admin' } }
        : null,
      body: fixture.body,
      params: fixture.params,
      query: fixture.query
    }
  }

  return eventObject as T
}
