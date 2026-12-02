import { describe, expect, it } from 'vitest'

import { parseD1RawRows, toSqliteProxyResult } from '../d1-http-proxy.ts'

describe('D1 HTTP sqlite-proxy mapping', () => {
  it('reads /raw column+rows payloads', () => {
    const parsed = parseD1RawRows([{
      success: true,
      results: {
        columns: ['id', 'name'],
        rows: [[1, 'one'], [2, 'two']]
      },
      meta: { changes: 0, last_row_id: 0 }
    }])
    expect(parsed.rows).toEqual([[1, 'one'], [2, 'two']])
  })

  it('maps all / get / run the way sqlite-proxy expects', () => {
    const rows = [['job-1'], ['job-2']]
    expect(toSqliteProxyResult('all', rows, {})).toEqual({ rows })
    expect(toSqliteProxyResult('get', rows, {})).toEqual({ rows: ['job-1'] })
    expect(toSqliteProxyResult('get', [], {})).toEqual({ rows: undefined })
    expect(toSqliteProxyResult('run', [], { changes: 1, last_row_id: 9 })).toMatchObject({
      rows: [],
      changes: 1,
      lastInsertRowid: 9,
      meta: { changes: 1, rows_written: 1 }
    })
  })
})
