import { authRelations } from '@skald-scan/shared/auth-relations'
import { drizzle, type SqliteRemoteDatabase } from 'drizzle-orm/sqlite-proxy'

export type D1HttpProxyDatabase = SqliteRemoteDatabase<unknown, typeof authRelations>

type D1RawMeta = {
  changes?: number
  last_row_id?: number
}

type D1RawResult = {
  results?: unknown
  meta?: D1RawMeta
  success?: boolean
}

export type D1HttpProxyQuery = {
  sql: string
  params: unknown[]
  method: 'all' | 'get' | 'run'
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }
  return value as Record<string, unknown>
}

export function parseD1RawRows(result: unknown): {
  rows: unknown[][]
  meta: D1RawMeta
} {
  const first = Array.isArray(result) ? result[0] : result
  const payload = asRecord(first) as D1RawResult | null
  const meta = payload?.meta ?? {}
  const results = payload?.results

  if (Array.isArray(results)) {
    if (results.length === 0 || Array.isArray(results[0])) {
      return { rows: results as unknown[][], meta }
    }
    return {
      rows: results.map(row => Object.values(asRecord(row) ?? {})),
      meta
    }
  }

  const wrapped = asRecord(results)
  if (wrapped && Array.isArray(wrapped.rows)) {
    return { rows: wrapped.rows as unknown[][], meta }
  }

  return { rows: [], meta }
}

export function toSqliteProxyResult(
  method: D1HttpProxyQuery['method'],
  rows: unknown[][],
  meta: D1RawMeta
): { rows: unknown[] } {
  switch (method) {
    case 'get':
      return { rows: rows[0] as unknown[] }
    case 'run': {
      const changes = meta.changes ?? 0
      return {
        rows: [],
        changes,
        lastInsertRowid: meta.last_row_id ?? 0,
        meta: {
          changes,
          rows_written: changes
        }
      } as { rows: unknown[] }
    }
    case 'all':
      return { rows }
    default: {
      const _exhaustive: never = method
      throw new Error(`Unsupported sqlite-proxy method: ${String(_exhaustive)}`)
    }
  }
}

async function d1RawQuery(
  input: {
    accountId: string
    apiToken: string
    databaseId: string
    fetch: typeof fetch
  },
  sql: string,
  params: unknown[]
): Promise<{ rows: unknown[][], meta: D1RawMeta }> {
  const response = await input.fetch(
    `https://api.cloudflare.com/client/v4/accounts/${input.accountId}/d1/database/${input.databaseId}/raw`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.apiToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ sql, params }),
      signal: AbortSignal.timeout(30_000)
    }
  )
  const text = await response.text()
  let payload: {
    success?: boolean
    result?: unknown
    errors?: Array<{ message?: string }>
  } = {}
  if (text) {
    try {
      payload = JSON.parse(text) as typeof payload
    } catch {
      if (!response.ok) {
        throw new Error(`D1 HTTP ${response.status}: ${text.slice(0, 300)}`)
      }
      throw new Error(`D1 HTTP returned invalid JSON: ${text.slice(0, 300)}`)
    }
  }
  if (!response.ok || payload.success === false) {
    const detail = payload.errors?.[0]?.message ?? `HTTP ${response.status}`
    throw new Error(`D1 HTTP ${detail}`)
  }
  return parseD1RawRows(payload.result)
}

/**
 * Drizzle sqlite-proxy over the D1 HTTP `/raw` API (Node / Coolify).
 * Worker ingest keeps `drizzle-orm/d1` against the bound D1.
 */
export function createD1HttpProxy(input: {
  accountId: string
  apiToken: string
  databaseId: string
  fetch?: typeof fetch
}): D1HttpProxyDatabase {
  const client = {
    accountId: input.accountId,
    apiToken: input.apiToken,
    databaseId: input.databaseId,
    fetch: input.fetch ?? fetch
  }

  return drizzle(
    {
      get: async (sql, params) => {
        const queried = await d1RawQuery(client, sql, params)
        return queried.rows[0]
      },
      all: async (sql, params) => {
        const queried = await d1RawQuery(client, sql, params)
        return queried.rows
      },
      run: async (sql, params) => {
        const queried = await d1RawQuery(client, sql, params)
        const changes = queried.meta.changes ?? 0
        return {
          changes,
          lastInsertRowid: queried.meta.last_row_id ?? 0,
          meta: {
            changes,
            rows_written: changes
          }
        }
      },
      batch: async (queries) => Promise.all(
        queries.map(async (query) => {
          const queried = await d1RawQuery(client, query.sql, query.params)
          if (query.method === 'get') {
            return queried.rows[0]
          }
          if (query.method === 'all') {
            return queried.rows
          }
          const changes = queried.meta.changes ?? 0
          return {
            changes,
            lastInsertRowid: queried.meta.last_row_id ?? 0,
            meta: {
              changes,
              rows_written: changes
            }
          }
        })
      )
    },
    { relations: authRelations }
  )
}
