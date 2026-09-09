import { CloudflareApiError } from './cloudflare-api.ts'

export const PULL_BACKOFF_CAP_MS = 60_000

export function isRetryablePullError(error: unknown): boolean {
  if (!(error instanceof CloudflareApiError)) {
    return false
  }
  return error.status === 429 || error.status >= 500
}

export function pullErrorSleepMs(
  error: unknown,
  idleMs: number,
  consecutiveFailures: number
): number {
  if (!isRetryablePullError(error)) {
    return idleMs
  }
  const attempt = Math.max(1, consecutiveFailures)
  return Math.min(PULL_BACKOFF_CAP_MS, idleMs * (2 ** attempt))
}
