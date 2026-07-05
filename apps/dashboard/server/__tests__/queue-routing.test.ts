import { describe, expect, it } from 'vitest'

import { isDownloadQueueMessage, queueBindingForMessage } from '../utils/queue-routing'
import type { SyncQueueMessage } from '../utils/storage'

describe('queueBindingForMessage', () => {
  it('routes control message types to SYNC_QUEUE', () => {
    const controlMessages: SyncQueueMessage[] = [
      { type: 'import-manga', jobId: 'j1', sourceId: 'mangadex', sourceMangaId: 'md-1' },
      { type: 'sync-chapters', jobId: 'j2', mangaId: 'm-1', sourceId: 'mangadex', sourceMangaId: 'md-1' },
      { type: 'resolve-fallback', jobId: 'j3', mangaId: 'm-1' }
    ]

    for (const message of controlMessages) {
      expect(queueBindingForMessage(message)).toBe('SYNC_QUEUE')
      expect(isDownloadQueueMessage(message)).toBe(false)
    }
  })

  it('routes download message types to SYNC_DOWNLOAD_QUEUE', () => {
    const downloadMessages: SyncQueueMessage[] = [
      {
        type: 'download-pages',
        jobId: 'j4',
        mangaId: 'm-1',
        chapterId: 'c-1',
        sourceId: 'mangadex',
        sourceChapterId: 'ch-1'
      },
      {
        type: 'extract-zip',
        jobId: 'j5',
        mangaId: 'm-1',
        chapterId: 'c-1',
        tempR2Key: 'temp/j5.zip'
      }
    ]

    for (const message of downloadMessages) {
      expect(queueBindingForMessage(message)).toBe('SYNC_DOWNLOAD_QUEUE')
      expect(isDownloadQueueMessage(message)).toBe(true)
    }
  })
})
