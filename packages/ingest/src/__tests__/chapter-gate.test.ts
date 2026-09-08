import { describe, expect, it } from 'vitest'

import { createChapterGate } from '../utils/chapter-gate.ts'

describe('createChapterGate', () => {
  it('runs the same Chapter one at a time', async () => {
    const runExclusive = createChapterGate()
    const order: string[] = []

    const first = runExclusive('ch-1', async () => {
      order.push('a-start')
      await new Promise(resolve => setTimeout(resolve, 30))
      order.push('a-end')
    })
    const second = runExclusive('ch-1', async () => {
      order.push('b-start')
      order.push('b-end')
    })

    await Promise.all([first, second])
    expect(order).toEqual(['a-start', 'a-end', 'b-start', 'b-end'])
  })

  it('lets different Chapters proceed together', async () => {
    const runExclusive = createChapterGate()
    const order: string[] = []

    await Promise.all([
      runExclusive('ch-a', async () => {
        order.push('a-start')
        await new Promise(resolve => setTimeout(resolve, 20))
        order.push('a-end')
      }),
      runExclusive('ch-b', async () => {
        order.push('b-start')
        await new Promise(resolve => setTimeout(resolve, 5))
        order.push('b-end')
      })
    ])

    expect(order[0]).toBe('a-start')
    expect(order).toContain('b-start')
    expect(order.indexOf('b-end')).toBeLessThan(order.indexOf('a-end'))
  })
})
