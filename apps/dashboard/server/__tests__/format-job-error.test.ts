import { describe, expect, it } from 'vitest'

import { formatJobError, parseJobErrorFromMetadata } from '../utils/format-job-error'

describe('formatJobError', () => {
  it('formats Error with cause message', () => {
    const error = new TypeError('fetch failed', { cause: new Error('ECONNRESET') })
    expect(formatJobError(error)).toBe('fetch failed (ECONNRESET)')
  })

  it('stringifies non-error values', () => {
    expect(formatJobError('boom')).toBe('boom')
  })
})

describe('parseJobErrorFromMetadata', () => {
  it('extracts error field from JSON metadata', () => {
    expect(parseJobErrorFromMetadata(JSON.stringify({ error: 'Source API timeout' })))
      .toBe('Source API timeout')
  })

  it('returns raw metadata when JSON has no error field', () => {
    expect(parseJobErrorFromMetadata('plain failure')).toBe('plain failure')
  })
})
