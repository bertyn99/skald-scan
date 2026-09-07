import { authRelations } from '@skald-scan/shared/auth-relations'
import { drizzle, type SqliteRemoteDatabase } from 'drizzle-orm/sqlite-proxy'

export type D1HttpProxyDatabase = SqliteRemoteDatabase<typeof authRelations>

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
      return { rows: rows[0] ?? [] }
    case 'run':
      return {
        rows: [],
        changes: meta.changes ?? 0,
        lastInsertRowid: meta.last_row_id ?? 0
      } as { rows: unknown[] }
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
      body: JSON.stringify({ sql, params })
    }
  )
  const payload = await response.json() as {
    success?: boolean
    result?: unknown
    errors?: Array<{ message?: string }>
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

  const exec = async (
    sql: string,
    params: unknown[],
    method: D1HttpProxyQuery['method']
  ) => {
    const queried = await d1RawQuery(client, sql, params)
    return toSqliteProxyResult(method, queried.rows, queried.meta)
  }

  return drizzle(
    async (sql, params, method) => exec(sql, params, method as D1HttpProxyQuery['method']),
    async (queries) => Promise.all(
      queries.map(query => exec(
        query.sql,
        query.params,
        query.method as D1HttpProxyQuery['method']
      ))
    ),
    { relations: authRelations }
  )
}
