import { beforeAll, describe, expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { nodeSQLiteCodecs } from 'drizzle-orm/node-sqlite'

import { users } from '../schema/auth'
import { now } from '../utils/time'

// Drizzle 1.0.0-rc.6 encodes { mode: 'timestamp_ms' } via SQLiteTimestamp.mapToDriverValue
// (Date -> epoch ms) and decodes driver values via the dialect codec
// (`nodeSQLiteCodecs['integer:timestamp_ms'].normalize` / `d1` codec: epoch ms -> Date).
//
// This test exercises that against a real in-memory SQLite table to prove the
// full round-trip: Date insert -> int storage -> Date read -> query comparison.

const sqlite = new DatabaseSync(':memory:')

beforeAll(() => {
  sqlite.exec(`CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT,
    email_verified INTEGER NOT NULL DEFAULT 0,
    role TEXT NOT NULL DEFAULT 'reader',
    image_url TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`)
})

const createdAt = users.createdAt as unknown as {
  mapToDriverValue: (v: Date) => number
  codec: keyof typeof nodeSQLiteCodecs
  name: string
}
const updatedAt = users.updatedAt as unknown as typeof createdAt

describe('timestamp_ms round-trip', () => {
  it('mapToDriverValue returns epoch ms', () => {
    const fixed = new Date('2026-06-20T13:00:00.000Z')
    expect(createdAt.mapToDriverValue(fixed)).toBe(fixed.getTime())
  })

  it('dialect codec normalize returns a Date', () => {
    const epoch = 1_718_879_600_000
    const result = nodeSQLiteCodecs[createdAt.codec]!.normalize!(epoch) as Date
    expect(result).toBeInstanceOf(Date)
    expect(result.getTime()).toBe(epoch)
  })

  it('full insert/read round-trip via raw SQLite', () => {
    const fixed = new Date('2026-06-20T13:00:00.000Z')
    const stmt = sqlite.prepare(
      'INSERT INTO users (id, email, created_at, updated_at) VALUES (?, ?, ?, ?)'
    )
    stmt.run('ts-1', 'ts-1@example.com', createdAt.mapToDriverValue(fixed), updatedAt.mapToDriverValue(fixed))

    const row = sqlite.prepare('SELECT created_at, updated_at FROM users WHERE id = ?').get('ts-1') as {
      created_at: number
      updated_at: number
    }
    expect(typeof row.created_at).toBe('number')
    expect(row.created_at).toBe(fixed.getTime())

    const readBack = nodeSQLiteCodecs[createdAt.codec]!.normalize!(row.created_at) as Date
    expect(readBack).toBeInstanceOf(Date)
    expect(readBack.toISOString()).toBe(fixed.toISOString())
  })

  it('now() is accepted by mapToDriverValue', () => {
    const before = Date.now()
    const ms = createdAt.mapToDriverValue(now())
    expect(ms).toBeGreaterThanOrEqual(before)
  })

  it('query comparison: stored epoch ms > cutoff epoch ms', () => {
    const recent = new Date()
    sqlite.prepare(
      'INSERT INTO users (id, email, created_at, updated_at) VALUES (?, ?, ?, ?)'
    ).run('ts-cmp', 'ts-cmp@example.com', createdAt.mapToDriverValue(recent), updatedAt.mapToDriverValue(recent))

    const cutoff = Date.now() - 60_000
    const rows = sqlite.prepare('SELECT id FROM users WHERE updated_at > ?').all(cutoff) as Array<{ id: string }>
    expect(rows.map(r => r.id)).toContain('ts-cmp')
  })
})
