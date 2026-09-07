import { describe, expect, it } from 'vitest'

import {
  ingestRetryDelaySeconds,
  isDlqQueue
} from '../consume.ts'
import { isIngestQueueMessage } from '../utils/storage.ts'

describe('ingestRetryDelaySeconds', () => {
  it('doubles the base delay per attempt', () => {
    expect(ingestRetryDelaySeconds(1)).toBe(30)
    expect(ingestRetryDelaySeconds(2)).toBe(60)
    expect(ingestRetryDelaySeconds(3)).toBe(120)
  })
})

describe('isDlqQueue', () => {
  it('matches download DLQ names', () => {
    expect(isDlqQueue('skald-scan-prod-sync-download-dlq')).toBe(true)
    expect(isDlqQueue('skald-scan-prod-sync-download-queue')).toBe(false)
  })
})

describe('isIngestQueueMessage', () => {
  it('accepts download-pages and extract-zip', () => {
    expect(isIngestQueueMessage({
      type: 'download-pages',
      jobId: 'j',
      mangaId: 'm',
      chapterId: 'c',
      sourceId: 's',
      sourceChapterId: 'sc'
    })).toBe(true)
    expect(isIngestQueueMessage({
      type: 'extract-zip',
      jobId: 'j',
      mangaId: 'm',
      chapterId: 'c',
      tempR2Key: 'tmp/x'
    })).toBe(true)
  })

  it('rejects control-queue payloads', () => {
    expect(isIngestQueueMessage({ type: 'sync-chapters', jobId: 'j' })).toBe(false)
    expect(isIngestQueueMessage(null)).toBe(false)
  })
})
