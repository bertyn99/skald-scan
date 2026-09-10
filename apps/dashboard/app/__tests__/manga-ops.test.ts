import { describe, expect, it, vi } from 'vitest'

import { createMangaOps } from '../../app/utils/manga-ops'

function createOps(request = vi.fn()) {
  const sleep = vi.fn().mockResolvedValue(undefined)
  return {
    request,
    sleep,
    ops: createMangaOps({ request, sleep })
  }
}

describe('createMangaOps', () => {
  it('hides Catalog mutation paths and bodies', async () => {
    const { request, ops } = createOps(vi.fn().mockResolvedValue({ queued: 3 }))

    await ops.sync('m1')
    await ops.syncSource('m1', 'row-1')
    await ops.patchSource('m1', 'row-1', { autoSyncEnabled: true })
    await ops.linkSource('m1', 'comick', 'c-1')
    await ops.pruneDuplicates('m1')
    await ops.syncRange('m1', { sourceId: 'comick', fromChapter: 1, toChapter: 10 })
    await ops.getChapterProgress('m1', ['c1', 'c2'])
    await ops.updateLanguages('m1', ['en', 'fr'])
    await ops.updateMetadata('m1', {
      title: ' Solo ',
      author: ' A ',
      artist: '',
      description: '  ',
      tags: 'action,  fantasy ',
      status: 'ongoing'
    })
    await ops.deleteManga('m1')
    await ops.cancelJob('job-9')

    expect(request.mock.calls.map(call => [call[0], call[1]])).toEqual([
      ['/api/manga/m1/sync', { method: 'POST' }],
      ['/api/manga/m1/sources/row-1/sync', { method: 'POST' }],
      ['/api/manga/m1/sources/row-1', { method: 'PUT', body: { autoSyncEnabled: true } }],
      ['/api/manga/m1/sources/link', {
        method: 'POST',
        body: { sourceId: 'comick', sourceMangaId: 'c-1' }
      }],
      ['/api/manga/m1/prune-duplicate-chapters', { method: 'POST' }],
      ['/api/manga/m1/sync-range', {
        method: 'POST',
        body: { sourceId: 'comick', fromChapter: 1, toChapter: 10 }
      }],
      ['/api/manga/m1/chapter-progress', {
        query: { ids: 'c1,c2' }
      }],
      ['/api/manga/m1/languages', { method: 'PUT', body: { languages: ['en', 'fr'] } }],
      ['/api/manga/m1', {
        method: 'PUT',
        body: {
          title: 'Solo',
          author: 'A',
          artist: null,
          description: null,
          tags: JSON.stringify(['action', 'fantasy']),
          status: 'ongoing'
        }
      }],
      ['/api/manga/m1', { method: 'DELETE' }],
      ['/api/admin/jobs/job-9/cancel', { method: 'POST' }]
    ])
  })

  it('polls Fallback until the Job settles', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce({ jobId: 'fb-1' })
      .mockResolvedValueOnce({
        status: 'processing',
        autoLinked: [],
        candidates: [],
        libraryDescription: null
      })
      .mockResolvedValueOnce({
        status: 'completed',
        autoLinked: [{ sourceId: 'comick', sourceMangaId: 'c-1' }],
        candidates: [],
        libraryDescription: 'desc'
      })
    const { ops, sleep } = createOps(request)
    const onSnapshot = vi.fn()

    const snapshot = await ops.runFallback('m1', { onSnapshot })

    expect(snapshot.status).toBe('completed')
    expect(sleep).toHaveBeenCalledTimes(1)
    expect(onSnapshot).toHaveBeenCalledTimes(2)
    expect(request).toHaveBeenNthCalledWith(1, '/api/manga/m1/fallback', { method: 'POST' })
    expect(request).toHaveBeenNthCalledWith(2, '/api/manga/m1/fallback-candidates', {
      query: { jobId: 'fb-1' }
    })
  })

  it('stops Fallback polling when shouldContinue becomes false', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce({ jobId: 'fb-1' })
      .mockResolvedValue({
        status: 'queued',
        autoLinked: [],
        candidates: [],
        libraryDescription: null
      })
    const { ops, sleep } = createOps(request)

    const snapshot = await ops.runFallback('m1', { shouldContinue: () => false })

    expect(snapshot.status).toBe('queued')
    expect(sleep).not.toHaveBeenCalled()
  })

  it('waits for Import until the Job settles or times out', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce({ status: 'processing' })
      .mockResolvedValueOnce({ status: 'completed', mangaId: 'm1' })
    const { ops, sleep } = createOps(request)

    const settled = await ops.waitForImport('job-1')
    expect(settled).toEqual({
      snapshot: { status: 'completed', mangaId: 'm1' },
      timedOut: false
    })
    expect(sleep).toHaveBeenCalledTimes(2)

    request.mockReset()
    request.mockResolvedValue({ status: 'processing' })
    const timedOut = await ops.waitForImport('job-2', { maxAttempts: 2 })
    expect(timedOut.timedOut).toBe(true)
    expect(timedOut.snapshot).toEqual({ status: 'processing' })
  })
})
