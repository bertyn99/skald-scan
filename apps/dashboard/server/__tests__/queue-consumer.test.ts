import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  isDlqQueue,
  processQueueBatch,
  type QueueHandlerEnv,
  type QueueMessage
} from '../utils/queue-consumer'
import { QueueRetryAfterError } from '../utils/queue-errors'

const mockHandleImportManga = vi.hoisted(() => vi.fn())
const mockFailQueueJob = vi.hoisted(() => vi.fn())

vi.mock('../services/import-manga', () => ({
  handleImportManga: mockHandleImportManga
}))

vi.mock('../services/sync-chapters', () => ({
  handleSyncChapters: vi.fn()
}))

vi.mock('../services/download-pages', () => ({
  handleDownloadPages: vi.fn()
}))

vi.mock('../services/extract-zip', () => ({
  handleExtractZip: vi.fn()
}))

vi.mock('../services/resolve-fallback', () => ({
  handleResolveFallback: vi.fn()
}))

vi.mock('../utils/storage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/storage')>()
  return {
    ...actual,
    failQueueJob: mockFailQueueJob
  }
})

function createMessage(overrides: Partial<QueueMessage> = {}): QueueMessage {
  return {
    id: 'msg-1',
    attempts: 1,
    body: {
      type: 'import-manga',
      jobId: 'job-1',
      sourceId: 'mangadex',
      sourceMangaId: 'md-1'
    },
    ack: vi.fn(),
    retry: vi.fn(),
    ...overrides
  }
}

function createEnv(): QueueHandlerEnv {
  return {
    DB: {} as D1Database,
    STORAGE: {} as R2Bucket,
    SYNC_QUEUE: { send: vi.fn() },
    SYNC_DOWNLOAD_QUEUE: { send: vi.fn() }
  }
}

describe('isDlqQueue', () => {
  it('detects DLQ queue names by suffix', () => {
    expect(isDlqQueue('skald-scan-bertyn-sync-control-dlq')).toBe(true)
    expect(isDlqQueue('skald-scan-bertyn-sync-download-dlq')).toBe(true)
    expect(isDlqQueue('skald-scan-bertyn-sync-control-queue')).toBe(false)
    expect(isDlqQueue('skald-scan-bertyn-sync-download-queue')).toBe(false)
  })
})

describe('processQueueBatch', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockFailQueueJob.mockResolvedValue(undefined)
    mockHandleImportManga.mockResolvedValue(undefined)
  })

  it('acks primary queue messages on success', async () => {
    const message = createMessage()
    await processQueueBatch(
      { queue: 'skald-scan-bertyn-sync-control-queue', messages: [message] },
      createEnv()
    )

    expect(message.ack).toHaveBeenCalledOnce()
    expect(message.retry).not.toHaveBeenCalled()
  })

  it('retries primary queue messages without acking when attempts remain', async () => {
    mockHandleImportManga.mockRejectedValueOnce(new Error('transient'))
    const message = createMessage({ attempts: 2 })

    await processQueueBatch(
      { queue: 'skald-scan-bertyn-sync-control-queue', messages: [message] },
      createEnv()
    )

    expect(message.retry).toHaveBeenCalledWith({ delaySeconds: 60 })
    expect(message.ack).not.toHaveBeenCalled()
  })

  it('retries terminal failures so Cloudflare DLQ can take delivery', async () => {
    const error = new Error('terminal')
    mockHandleImportManga.mockRejectedValueOnce(error)
    const message = createMessage({ attempts: 4 })

    await processQueueBatch(
      { queue: 'skald-scan-bertyn-sync-control-queue', messages: [message] },
      createEnv()
    )

    expect(message.retry).toHaveBeenCalled()
    expect(message.ack).not.toHaveBeenCalled()
    expect(mockFailQueueJob).toHaveBeenCalledWith(
      expect.anything(),
      'job-1',
      error,
      expect.objectContaining({ exhaustedRetries: true })
    )
  })

  it('retries rate-limit delays without acking', async () => {
    mockHandleImportManga.mockRejectedValueOnce(new QueueRetryAfterError('cooldown', 45))
    const message = createMessage()

    await processQueueBatch(
      { queue: 'skald-scan-bertyn-sync-control-queue', messages: [message] },
      createEnv()
    )

    expect(message.retry).toHaveBeenCalledWith({ delaySeconds: 45 })
    expect(message.ack).not.toHaveBeenCalled()
  })

  it('acks DLQ messages after recording failure with control severity', async () => {
    const message = createMessage()
    await processQueueBatch(
      { queue: 'skald-scan-bertyn-sync-control-dlq', messages: [message] },
      createEnv()
    )

    expect(mockFailQueueJob).toHaveBeenCalledWith(
      expect.anything(),
      'job-1',
      'Message moved to dead-letter queue',
      expect.objectContaining({ sourceQueue: 'control', severity: 'high' })
    )
    expect(message.ack).toHaveBeenCalledOnce()
    expect(mockHandleImportManga).not.toHaveBeenCalled()
  })

  it('tags download DLQ messages with low severity', async () => {
    const message = createMessage({
      body: {
        type: 'download-pages',
        jobId: 'job-dl',
        mangaId: 'm-1',
        chapterId: 'c-1',
        sourceId: 'mangadex',
        sourceChapterId: 'ch-1'
      }
    })

    await processQueueBatch(
      { queue: 'skald-scan-bertyn-sync-download-dlq', messages: [message] },
      createEnv()
    )

    expect(mockFailQueueJob).toHaveBeenCalledWith(
      expect.anything(),
      'job-dl',
      'Message moved to dead-letter queue',
      expect.objectContaining({ sourceQueue: 'download', severity: 'low' })
    )
    expect(message.ack).toHaveBeenCalledOnce()
  })
})
