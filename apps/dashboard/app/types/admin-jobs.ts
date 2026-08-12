export type JobStatus = 'processing' | 'completed' | 'failed' | 'cancelled'
export type JobQueue = 'control' | 'download'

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
