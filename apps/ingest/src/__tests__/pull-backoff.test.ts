import { describe, expect, it } from 'vitest'

import { CloudflareApiError } from '../cloudflare-api.ts'
import { PULL_BACKOFF_CAP_MS, pullErrorSleepMs } from '../pull-backoff.ts'

describe('pullErrorSleepMs', () => {
  it('backs off on Cloudflare Queues 504 upstream unavailability', () => {
    const error = new CloudflareApiError(
      504,
      '/queues/q/messages/pull',
      '{"errors":[{"code":7009,"message":"Upstream service unavailable"}]}'
    )
    expect(pullErrorSleepMs(error, 2000, 1)).toBe(4000)
    expect(pullErrorSleepMs(error, 2000, 2)).toBe(8000)
    expect(pullErrorSleepMs(error, 2000, 8)).toBe(PULL_BACKOFF_CAP_MS)
  })

  it('keeps the idle interval for non-retryable errors', () => {
    expect(pullErrorSleepMs(new Error('boom'), 2000, 4)).toBe(2000)
  })
})
