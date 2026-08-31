import { beforeEach, describe, expect, it, vi } from 'vitest'

import importPostHandler from '../api/sources/import.post'
import importStatusGetHandler from '../api/import/status/[jobId].get'

const { mockGet, mockReadBody, mockPrepareMangaImport, mockDispatchSyncQueueMessage } = vi.hoisted(() => ({
  mockGet: vi.fn(),
  mockReadBody: vi.fn((event: { context?: { body?: unknown } }) => Promise.resolve(event.context?.body)),
  mockPrepareMangaImport: vi.fn(),
  mockDispatchSyncQueueMessage: vi.fn()
}))

vi.mock('../services/prepare-manga-import', () => ({
  prepareMangaImport: mockPrepareMangaImport,
  markMangaSourceImportError: vi.fn().mockResolvedValue(undefined)
}))

vi.mock('../utils/import-languages', () => ({
  resolveFirstImportLanguages: vi.fn((sourceId: string) => (
    sourceId === 'japscan' ? ['fr'] : sourceId === 'olympusxyz' ? ['es'] : ['en']
  ))
}))

vi.mock('../utils/sync-queue', () => ({
  dispatchSyncQueueMessage: mockDispatchSyncQueueMessage,
  getSyncQueueRuntimeEnvFromEvent: vi.fn((event: { context?: { cloudflare?: { env?: Record<string, unknown> } } }) => {
    const env = event.context?.cloudflare?.env ?? {}
    return {
      DB: env.DB,
      STORAGE: env.STORAGE,
      SYNC_QUEUE: env.SYNC_QUEUE,
      SYNC_DOWNLOAD_QUEUE: env.SYNC_DOWNLOAD_QUEUE ?? { send: vi.fn() }
    }
  })
}))

vi.mock('h3', async (importOriginal) => {
  const actual = await importOriginal<typeof import('h3')>()
  return {
    ...actual,
    readBody: mockReadBody
  }
})

vi.mock('drizzle-orm/d1', () => ({
  drizzle: vi.fn().mockReturnValue({
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    get: mockGet
  })
}))

type EventFixture = {
  auth?: boolean
  env?: Record<string, unknown>
  body?: unknown
  params?: Record<string, string>
  query?: Record<string, unknown>
}

const createEvent = <T>(fixture: EventFixture): T => {
  const eventObject = {
    context: {
      cloudflare: {
        env: {
          DB: {},
          SYNC_QUEUE: {
            send: vi.fn().mockResolvedValue(undefined)
          },
          ...fixture.env
        }
      },
      authSession: fixture.auth ? { session: { id: 'session-1' }, user: { id: 'user-1', role: 'admin' } } : null,
      body: fixture.body,
      params: fixture.params,
      query: fixture.query
    }
  }

  return eventObject as T
}

describe('import API routes', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mockGet.mockReset()
    mockPrepareMangaImport.mockReset()
    mockPrepareMangaImport.mockResolvedValue({ mangaId: 'lib-manga-1', created: true })
    mockDispatchSyncQueueMessage.mockReset()
    mockDispatchSyncQueueMessage.mockResolvedValue(undefined)
  })

  describe('POST /api/sources/import', () => {
    it('queues an import job and returns library mangaId', async () => {
      const uuid: `${string}-${string}-${string}-${string}-${string}`
        = '00000000-0000-4000-8000-000000000099'
      vi.spyOn(crypto, 'randomUUID').mockReturnValue(uuid)

      const queueSend = vi.fn().mockResolvedValue(undefined)

      const event = createEvent<Parameters<typeof importPostHandler>[0]>({
        auth: true,
        env: {
          SYNC_QUEUE: { send: queueSend },
          SYNC_DOWNLOAD_QUEUE: { send: vi.fn().mockResolvedValue(undefined) },
          STORAGE: { put: vi.fn(), get: vi.fn() }
        },
        body: {
          sourceId: 'mangadex',
          sourceMangaId: 'md-test-123',
          title: 'Test Manga'
        }
      })

      const result = await importPostHandler(event)

      expect(result.jobId).toBe(uuid)
      expect(result.mangaId).toBe('lib-manga-1')
      expect(result.asyncImport).toBe(true)
      expect(mockPrepareMangaImport).toHaveBeenCalledTimes(1)
      expect(mockDispatchSyncQueueMessage).toHaveBeenCalledTimes(1)
      expect(mockDispatchSyncQueueMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          SYNC_QUEUE: { send: queueSend },
          SYNC_DOWNLOAD_QUEUE: expect.objectContaining({ send: expect.any(Function) })
        }),
        {
          type: 'import-manga',
          jobId: uuid,
          sourceId: 'mangadex',
          sourceMangaId: 'md-test-123',
          libraryMangaId: 'lib-manga-1',
          languages: ['en']
        }
      )
    })

    it('queues JapScan import with French only', async () => {
      const uuid: `${string}-${string}-${string}-${string}-${string}`
        = '00000000-0000-4000-8000-000000000101'
      vi.spyOn(crypto, 'randomUUID').mockReturnValue(uuid)
      mockPrepareMangaImport.mockResolvedValue({ mangaId: 'lib-js-1', created: true })

      const event = createEvent<Parameters<typeof importPostHandler>[0]>({
        auth: true,
        env: {
          SYNC_QUEUE: { send: vi.fn().mockResolvedValue(undefined) },
          SYNC_DOWNLOAD_QUEUE: { send: vi.fn().mockResolvedValue(undefined) },
          STORAGE: { put: vi.fn(), get: vi.fn() }
        },
        body: {
          sourceId: 'japscan',
          sourceMangaId: 'js-1',
          title: 'One Piece'
        }
      })

      await importPostHandler(event)

      expect(mockPrepareMangaImport).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          sourceId: 'japscan',
          languages: ['fr']
        })
      )
      expect(mockDispatchSyncQueueMessage).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          sourceId: 'japscan',
          languages: ['fr']
        })
      )
    })

    it('rejects request without sourceMangaId', async () => {
      const event = createEvent<Parameters<typeof importPostHandler>[0]>({
        auth: true,
        body: { sourceId: 'mangadex' }
      })

      await expect(importPostHandler(event)).rejects.toThrow()
    })

    it('rejects request without sourceId', async () => {
      const event = createEvent<Parameters<typeof importPostHandler>[0]>({
        auth: true,
        body: { sourceMangaId: 'md-1' }
      })

      await expect(importPostHandler(event)).rejects.toThrow()
    })

    it('returns 500 when queue dispatch fails', async () => {
      const uuid: `${string}-${string}-${string}-${string}-${string}`
        = '00000000-0000-4000-8000-000000000100'
      vi.spyOn(crypto, 'randomUUID').mockReturnValue(uuid)
      mockDispatchSyncQueueMessage.mockRejectedValueOnce(new Error('inline queue failed'))

      const event = createEvent<Parameters<typeof importPostHandler>[0]>({
        auth: true,
        env: {
          SYNC_QUEUE: { send: vi.fn() },
          STORAGE: { put: vi.fn(), get: vi.fn() }
        },
        body: {
          sourceId: 'mangahere',
          sourceMangaId: 'pandora_hearts',
          title: 'Pandora Hearts'
        }
      })

      await expect(importPostHandler(event)).rejects.toMatchObject({
        statusCode: 500,
        statusMessage: 'Failed to queue import job'
      })
    })
  })

  describe('GET /api/import/status/:jobId', () => {
    it('returns queued status when job not found', async () => {
      mockGet.mockResolvedValue(null)

      const event = createEvent<Parameters<typeof importStatusGetHandler>[0]>({
        auth: true,
        params: { jobId: 'job-unknown' }
      })

      const result = await importStatusGetHandler(event)

      expect(result).toEqual({ status: 'queued' })
    })

    it('returns processing status when job is processing', async () => {
      mockGet.mockResolvedValue({
        jobId: 'job-1',
        status: 'processing',
        metadata: null
      })

      const event = createEvent<Parameters<typeof importStatusGetHandler>[0]>({
        auth: true,
        params: { jobId: 'job-1' }
      })

      const result = await importStatusGetHandler(event)

      expect(result).toMatchObject({ status: 'processing' })
    })

    it('returns completed status with progress when metadata has counts', async () => {
      mockGet.mockResolvedValue({
        jobId: 'job-2',
        status: 'completed',
        metadata: JSON.stringify({ newChapters: 5, pagesCount: 100, mangaId: 'lib-1' })
      })

      const event = createEvent<Parameters<typeof importStatusGetHandler>[0]>({
        auth: true,
        params: { jobId: 'job-2' }
      })

      const result = await importStatusGetHandler(event)

      expect(result).toMatchObject({
        status: 'completed',
        progress: { chapters: 5, pages: 100 },
        mangaId: 'lib-1'
      })
    })

    it('returns failed status with parsed error metadata', async () => {
      mockGet.mockResolvedValue({
        jobId: 'job-3',
        status: 'failed',
        metadata: JSON.stringify({ error: 'Source API timeout' })
      })

      const event = createEvent<Parameters<typeof importStatusGetHandler>[0]>({
        auth: true,
        params: { jobId: 'job-3' }
      })

      const result = await importStatusGetHandler(event)

      expect(result.status).toBe('failed')
      expect(result.error).toBe('Source API timeout')
    })
  })
})
