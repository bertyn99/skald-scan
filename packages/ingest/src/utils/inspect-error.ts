import { SourceError, type SourceErrorCode } from '@skald-scan/sources'
import { createError, EvlogError } from 'evlog'

import { QueueRetryAfterError } from './queue-errors.ts'

export type IngestErrorInfo = {
  name: string
  message: string
  sourceCode?: SourceErrorCode
  httpStatus?: number
  upstreamCode?: string
  retryable: boolean
}

const HTTP_STATUS_IN_MESSAGE = /\((\d{3})\)/
const UPSTREAM_CODE_IN_MESSAGE = /:\s*([a-z][a-z0-9_]{3,})\s*$/i
const TERMINAL_SOURCE_CODES: ReadonlySet<SourceErrorCode> = new Set([
  'NOT_FOUND',
  'PARSE_ERROR',
  'NOT_CONTENT',
  'UNKNOWN_SOURCE',
  'INVALID_QUERY'
])
const TERMINAL_HTTP_STATUSES = new Set([404, 410, 451])

function walkErrorChain(error: unknown): unknown[] {
  const chain: unknown[] = []
  let current: unknown = error
  for (let depth = 0; depth < 6 && current; depth += 1) {
    chain.push(current)
    if (current instanceof Error && current.cause !== undefined) {
      current = current.cause
      continue
    }
    break
  }
  return chain
}

function readHttpStatus(value: unknown): number | undefined {
  if (typeof value === 'object' && value !== null && 'status' in value) {
    const status = (value as { status: unknown }).status
    if (typeof status === 'number' && status >= 100 && status <= 599) {
      return status
    }
  }
  if (value instanceof Error) {
    const match = HTTP_STATUS_IN_MESSAGE.exec(value.message)
    if (match) {
      return Number.parseInt(match[1]!, 10)
    }
  }
  return undefined
}

function readUpstreamCode(value: unknown): string | undefined {
  if (typeof value === 'object' && value !== null && 'details' in value) {
    const details = (value as {
      details?: { errors?: Array<{ title?: string, detail?: string }> }
    }).details
    const first = details?.errors?.[0]
    const fromDetails = first?.title ?? first?.detail
    if (fromDetails) {
      return fromDetails
    }
  }
  if (value instanceof Error) {
    const match = UPSTREAM_CODE_IN_MESSAGE.exec(value.message)
    if (match) {
      return match[1]
    }
  }
  return undefined
}

function isRetryable(info: Pick<IngestErrorInfo, 'sourceCode' | 'httpStatus'>): boolean {
  if (info.sourceCode && TERMINAL_SOURCE_CODES.has(info.sourceCode)) {
    return false
  }
  if (info.httpStatus != null && TERMINAL_HTTP_STATUSES.has(info.httpStatus)) {
    return false
  }
  return true
}

export function inspectIngestError(error: unknown): IngestErrorInfo {
  const chain = walkErrorChain(error)
  let sourceCode: SourceErrorCode | undefined
  let httpStatus: number | undefined
  let upstreamCode: string | undefined
  let name = 'Error'
  let message = String(error)

  if (error instanceof Error) {
    name = error.name
    message = error.message
  }

  for (const node of chain) {
    if (node instanceof SourceError && !sourceCode) {
      sourceCode = node.code
    }
    if (httpStatus == null) {
      httpStatus = readHttpStatus(node)
    }
    if (!upstreamCode) {
      upstreamCode = readUpstreamCode(node)
    }
  }

  return {
    name,
    message,
    retryable: isRetryable({ sourceCode, httpStatus }),
    ...(sourceCode ? { sourceCode } : {}),
    ...(httpStatus != null ? { httpStatus } : {}),
    ...(upstreamCode ? { upstreamCode } : {})
  }
}

function statusFromInfo(info: IngestErrorInfo): number {
  if (info.httpStatus != null) {
    return info.httpStatus
  }
  switch (info.sourceCode) {
    case 'NOT_FOUND':
      return 404
    case 'RATE_LIMITED':
      return 429
    case 'TIMEOUT':
      return 504
    case 'INVALID_QUERY':
    case 'UNKNOWN_SOURCE':
    case 'NOT_CONTENT':
      return 400
    case 'PARSE_ERROR':
    case 'UPSTREAM_ERROR':
      return 502
    case undefined:
      return 500
    default: {
      const _exhaustive: never = info.sourceCode
      void _exhaustive
      return 500
    }
  }
}

export function toIngestError(error: unknown): EvlogError {
  if (error instanceof EvlogError) {
    return error
  }

  if (error instanceof QueueRetryAfterError) {
    return createError({
      message: error.message,
      status: 429,
      code: 'RATE_LIMITED',
      why: `Source rate limit; retry after ${error.delaySeconds}s`,
      cause: error
    })
  }

  const info = inspectIngestError(error)
  const cause = error instanceof Error ? error : undefined
  return createError({
    message: info.message,
    status: statusFromInfo(info),
    code: info.sourceCode ?? info.name,
    why: info.upstreamCode ?? info.message,
    cause,
    internal: {
      retryable: info.retryable,
      ...(info.sourceCode ? { sourceCode: info.sourceCode } : {}),
      ...(info.upstreamCode ? { upstreamCode: info.upstreamCode } : {})
    }
  })
}
