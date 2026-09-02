import { describe, expect, it } from 'vitest'

import { formatJobError, parseJobErrorFromMetadata } from '../utils/format-job-error'

describe('formatJobError', () => {
  it('formats Error with cause message', () => {
    const error = new TypeError('fetch failed', { cause: new Error('ECONNRESET') })
    expect(formatJobError(error)).toContain('TypeError: fetch failed (ECONNRESET)')
  })

  it('includes RuntimeError name so WASM traps are not just "unreachable"', () => {
    const error = Object.assign(new Error('unreachable'), { name: 'RuntimeError' })
    error.stack = 'RuntimeError: unreachable\n    at wasm://wasm/001-webp_enc'
    expect(formatJobError(error)).toContain('RuntimeError: unreachable')
    expect(formatJobError(error)).toContain('wasm://wasm/001-webp_enc')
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
