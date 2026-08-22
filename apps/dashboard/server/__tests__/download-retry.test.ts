import { describe, expect, it } from 'vitest'

import {
  DOWNLOAD_RETRY_BASE_SECONDS,
  DOWNLOAD_RETRY_MAX_SECONDS,
  MAX_DOWNLOAD_ATTEMPTS,
  downloadRetryDelaySeconds,
  isDownloadRetryExhausted,
  nextDownloadAttemptAt
} from '../utils/download-retry'

describe('downloadRetryDelaySeconds', () => {
  it('backs off exponentially from the first failure', () => {
    expect(downloadRetryDelaySeconds(1)).toBe(DOWNLOAD_RETRY_BASE_SECONDS)
    expect(downloadRetryDelaySeconds(2)).toBe(60)
    expect(downloadRetryDelaySeconds(3)).toBe(120)
    expect(downloadRetryDelaySeconds(4)).toBe(240)
  })

  it('caps the delay', () => {
    expect(downloadRetryDelaySeconds(12)).toBe(DOWNLOAD_RETRY_MAX_SECONDS)
  })
})

describe('isDownloadRetryExhausted', () => {
  it('is false until MAX_DOWNLOAD_ATTEMPTS failures', () => {
    expect(isDownloadRetryExhausted(MAX_DOWNLOAD_ATTEMPTS - 1)).toBe(false)
    expect(isDownloadRetryExhausted(MAX_DOWNLOAD_ATTEMPTS)).toBe(true)
  })
})

describe('nextDownloadAttemptAt', () => {
  it('offsets from the given now', () => {
    const now = 1_700_000_000_000
    expect(nextDownloadAttemptAt(1, now).getTime()).toBe(now + 30_000)
  })
})
