export type PullLoopState = {
  running: boolean
  shuttingDown: boolean
  lastPullAt: string | null
  lastError: string | null
  lastQueue: 'download' | 'dlq' | 'idle' | null
  /** Messages leased from CF Queues since process start. */
  messagesPulled: number
  /** Messages finished by `consumeIngestMessage` (ack or retry). */
  messagesHandled: number
  lastBatchSize: number
}

export function createPullState(): PullLoopState {
  return {
    running: false,
    shuttingDown: false,
    lastPullAt: null,
    lastError: null,
    lastQueue: null,
    messagesPulled: 0,
    messagesHandled: 0,
    lastBatchSize: 0
  }
}
