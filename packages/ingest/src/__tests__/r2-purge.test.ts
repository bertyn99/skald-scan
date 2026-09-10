import { describe, expect, it, vi } from 'vitest'

import { purgeR2BaseKeys } from '../utils/chapter-operations.ts'
import { pageVariantR2Keys } from '../utils/page-r2-keys.ts'
import type { StorageBucketBinding } from '../utils/storage.ts'

/** Paid Workers allow 1000 subrequests per invocation. R2.delete counts. */
const WORKER_SUBREQUEST_BUDGET = 1000

function mockStorage() {
  const batches: string[][] = []
  const storage: StorageBucketBinding = {
    get: vi.fn(),
    put: vi.fn(),
    delete: vi.fn(async (keys: string | string[]) => {
      batches.push(Array.isArray(keys) ? keys : [keys])
    })
  }
  return { storage, batches }
}

describe('purgeR2BaseKeys', () => {
  it('deletes hundreds of page originals in a few R2 bulk calls, not per key', async () => {
    const pageCount = 795
    const baseKeys = Array.from(
      { length: pageCount },
      (_, i) => `manga/m/chapters/c/pages/${i + 1}.webp`
    )
    const expectedKeys = new Set(
      baseKeys.flatMap(key => [key, ...pageVariantR2Keys(key)])
    )
    const { storage, batches } = mockStorage()

    await purgeR2BaseKeys({ STORAGE: storage }, baseKeys)

    const deleted = batches.flat()
    expect(new Set(deleted)).toEqual(expectedKeys)
    expect(deleted).toHaveLength(expectedKeys.size)
    expect(batches.length).toBeLessThanOrEqual(
      Math.ceil(expectedKeys.size / WORKER_SUBREQUEST_BUDGET)
    )
    expect(batches.length).toBeLessThan(WORKER_SUBREQUEST_BUDGET)
    expect(batches.every(batch => batch.length <= WORKER_SUBREQUEST_BUDGET)).toBe(true)
  })
})
