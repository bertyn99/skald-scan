import { describe, expect, it } from 'vitest'

import { prefetchMap } from '../utils/prefetch-map.ts'

describe('prefetchMap', () => {
  it('starts the next fetch before the previous result is consumed', async () => {
    const started: number[] = []
    const values: number[] = []

    const gen = prefetchMap([1, 2, 3], async (n) => {
      started.push(n)
      await new Promise(resolve => setTimeout(resolve, 20))
      return n
    }, 2)

    const pendingFirst = gen.next()
    await new Promise(resolve => setTimeout(resolve, 5))
    expect(started).toEqual([1, 2])

    const first = await pendingFirst
    expect(first.value).toBe(1)
    expect(started).toEqual([1, 2, 3])

    for await (const n of gen) {
      values.push(n)
    }
    expect(values).toEqual([2, 3])
  })

  it('yields source order with concurrency 1', async () => {
    const out: number[] = []
    for await (const n of prefetchMap([3, 1, 2], async n => n, 1)) {
      out.push(n)
    }
    expect(out).toEqual([3, 1, 2])
  })

  it('does not leak unhandled rejections when a prefetch fails', async () => {
    const leaked: unknown[] = []
    const onUnhandled = (reason: unknown) => {
      leaked.push(reason)
    }
    process.on('unhandledRejection', onUnhandled)

    try {
      const gen = prefetchMap([1, 2, 3], async (n) => {
        await new Promise(resolve => setTimeout(resolve, n === 1 ? 5 : 25))
        throw new Error(`page ${n} failed`)
      }, 3)

      await expect(async () => {
        for await (const _value of gen) {
          // consume until the first page throws
        }
      }).rejects.toThrow('page 1 failed')

      await new Promise(resolve => setTimeout(resolve, 40))
      expect(leaked).toEqual([])
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })
})
