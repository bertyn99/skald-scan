import { describe, expect, it, vi } from 'vitest'

import { DEFAULT_HOMEPAGE_SECTIONS } from '@skald-scan/shared'

import { replaceHomepageLayout } from '../queries/homepage'
import type { DrizzleD1Database } from '../utils/drizzle'

describe('replaceHomepageLayout', () => {
  it('writes sections sequentially and never calls db.batch', async () => {
    const calls: string[] = []
    const db = {
      batch: vi.fn(async () => {
        throw new Error('local D1 batch must not be used')
      }),
      delete: vi.fn(async () => {
        calls.push('delete')
      }),
      insert: vi.fn(() => ({
        values: vi.fn(async () => {
          calls.push('insert')
        })
      }))
    }

    await replaceHomepageLayout(db as unknown as DrizzleD1Database, DEFAULT_HOMEPAGE_SECTIONS.map(section => ({
      ...section,
      mangaIds: section.id === 'featured' ? ['hero-1'] : []
    })))

    expect(db.batch).not.toHaveBeenCalled()
    expect(calls).toEqual(['delete', 'delete', 'insert', 'insert'])
    expect(db.delete).toHaveBeenCalledTimes(2)
    expect(db.insert).toHaveBeenCalledTimes(2)
  })

  it('skips item insert when no manga are pinned', async () => {
    const calls: string[] = []
    const db = {
      batch: vi.fn(),
      delete: vi.fn(async () => {
        calls.push('delete')
      }),
      insert: vi.fn(() => ({
        values: vi.fn(async () => {
          calls.push('insert')
        })
      }))
    }

    await replaceHomepageLayout(db as unknown as DrizzleD1Database, DEFAULT_HOMEPAGE_SECTIONS.map(section => ({
      ...section,
      mangaIds: []
    })))

    expect(db.batch).not.toHaveBeenCalled()
    expect(calls).toEqual(['delete', 'delete', 'insert'])
  })
})
