/** Failures on one Source before Slot failover (or Unavailable if no Slot candidate). */
export const MAX_DOWNLOAD_ATTEMPTS = 3

/** Same budget: three Download attempts on the assigned Source, then switch. */
export const SLOT_FAILOVER_AFTER_ATTEMPTS = MAX_DOWNLOAD_ATTEMPTS

export const DOWNLOAD_RETRY_BASE_SECONDS = 30

export const DOWNLOAD_RETRY_MAX_SECONDS = 30 * 60

export function downloadRetryDelaySeconds(attemptNumber: number): number {
  const exponent = Math.max(0, attemptNumber - 1)
  return Math.min(
    DOWNLOAD_RETRY_MAX_SECONDS,
    DOWNLOAD_RETRY_BASE_SECONDS * (2 ** exponent)
  )
}

export function isDownloadRetryExhausted(attemptCount: number): boolean {
  return attemptCount >= MAX_DOWNLOAD_ATTEMPTS
}

export function nextDownloadAttemptAt(
  attemptNumber: number,
  now = Date.now()
): Date {
  return new Date(now + downloadRetryDelaySeconds(attemptNumber) * 1000)
}
