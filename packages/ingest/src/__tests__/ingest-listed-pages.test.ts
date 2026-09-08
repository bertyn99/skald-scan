import { describe, expect, it, vi } from 'vitest'

import { ingestListedPages } from '../utils/ingest-listed-pages.ts'

describe('ingestListedPages', () => {
  it('stores pages in order while prefetching the next image', async () => {
    const fetchStarted: number[] = []
    const stored: number[] = []

    const rows = await ingestListedPages({
      env: {
        DB: {} as never,
        STORAGE: {
          put: vi.fn(async () => undefined),
          delete: vi.fn(async () => undefined)
        } as never,
        SYNC_DOWNLOAD_QUEUE: {} as never,
        encodeIngestedPage: async (bytes, contentType) => ({ bytes, contentType })
      },
      mangaId: 'manga-1',
      chapterId: 'ch-1',
      sourceId: 'mangahere',
      pages: [{ url: 'https://cdn.example/1.jpg' }, { url: 'https://cdn.example/2.jpg' }],
      prefetch: 2,
      fetchPage: async (url) => {
        fetchStarted.push(url.endsWith('1.jpg') ? 1 : 2)
        await new Promise(resolve => setTimeout(resolve, 15))
        return { buffer: new ArrayBuffer(4), contentType: 'image/jpeg' }
      },
      onStored: async (pageNumber) => {
        stored.push(pageNumber)
      }
    })

    expect(fetchStarted[0]).toBe(1)
    expect(fetchStarted).toContain(2)
    expect(stored).toEqual([1, 2])
    expect(rows.map(row => row.pageNumber)).toEqual([1, 2])
    expect(rows[0]?.r2Key).toContain('ch-1')
  })
})
