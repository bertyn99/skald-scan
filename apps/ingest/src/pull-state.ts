export type PullLoopState = {
  running: boolean
  shuttingDown: boolean
  lastPullAt: string | null
  lastError: string | null
  lastQueue: 'download' | 'dlq' | 'idle' | null
}

export function createPullState(): PullLoopState {
  return {
    running: false,
    shuttingDown: false,
    lastPullAt: null,
    lastError: null,
    lastQueue: null
  }
}
