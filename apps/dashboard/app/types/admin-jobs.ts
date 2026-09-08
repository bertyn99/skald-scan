export type JobStatus = 'processing' | 'completed' | 'failed' | 'cancelled'
export type JobQueue = 'control' | 'download'
export type JobResultTone = 'stored' | 'empty' | 'skipped' | 'partial' | 'unrecorded'

export type JobRow = {
  jobId: string
  status: JobStatus
  type: string
  typeLabel: string
  queue: JobQueue
  queueLabel: string
  mangaId: string | null
  chapterId: string | null
  detail: string | null
  resultTone: JobResultTone | null
  pagesListed: number | null
  pagesStored: number | null
  error: string | null
  processedAt: number | null
  claimedAt: number | null
}

export type JobsResponse = {
  summary: Record<JobQueue, Record<JobStatus, number>>
  summarySampleSize: number
  jobs: JobRow[]
  syncErrors: Array<{
    mangaId: string
    sourceId: string
    lastError: string | null
    syncStatus: string | null
  }>
}

export type JobQueueFilter = 'all' | JobQueue
export type JobStatusFilter = 'all' | JobStatus
