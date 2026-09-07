import { describe, expect, it } from 'vitest'
import { SourceError } from '@skald-scan/sources'

import { inspectIngestError, toIngestError } from '../utils/inspect-error.ts'

describe('inspectIngestError', () => {
  it('extracts SourceError code, HTTP status, and upstream code', () => {
    const error = new SourceError(
      'MangaDex request failed (404): not_found_http_exception',
      'NOT_FOUND'
    )
    const info = inspectIngestError(error)
    expect(info.sourceCode).toBe('NOT_FOUND')
    expect(info.httpStatus).toBe(404)
    expect(info.upstreamCode).toBe('not_found_http_exception')
    expect(info.retryable).toBe(false)

    const wrapped = toIngestError(error)
    expect(wrapped.status).toBe(404)
    expect(wrapped.code).toBe('NOT_FOUND')
    expect(wrapped.why).toBe('not_found_http_exception')
  })

  it('reads status from a nested cause', () => {
    const cause = Object.assign(new Error('at-home failed'), { status: 502 })
    const error = new SourceError('Invalid at-home response: missing data hash', 'UPSTREAM_ERROR', cause)
    const info = inspectIngestError(error)
    expect(info.httpStatus).toBe(502)
    expect(info.sourceCode).toBe('UPSTREAM_ERROR')
    expect(info.retryable).toBe(true)
    expect(toIngestError(error).status).toBe(502)
  })

  it('reads MangaDex error details from a nested client error', () => {
    const cause = Object.assign(new Error('MangaDex request failed'), {
      status: 404,
      details: {
        result: 'error',
        errors: [{ status: 404, title: 'not_found_http_exception' }]
      }
    })
    const error = new SourceError('MangaDex request failed (404)', 'NOT_FOUND', cause)
    const info = inspectIngestError(error)
    expect(info.httpStatus).toBe(404)
    expect(info.upstreamCode).toBe('not_found_http_exception')
    expect(info.retryable).toBe(false)
  })
})
