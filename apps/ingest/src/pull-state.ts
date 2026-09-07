export type PullLoopState = {
  running: boolean
  lastPullAt: string | null
  lastError: string | null
  lastQueue: 'download' | 'dlq' | 'idle' | null
}

export function createPullState(): PullLoopState {
  return {
    running: false,
    lastPullAt: null,
    lastError: null,
    lastQueue: null
  }
}
