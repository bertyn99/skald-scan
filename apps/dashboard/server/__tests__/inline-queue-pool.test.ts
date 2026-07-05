import { describe, expect, it, vi } from 'vitest'

import { createInlineQueuePool } from '../utils/inline-queue-pool'

function createGate() {
  const waiters: Array<() => void> = []

  return {
    wait: () => new Promise<void>((resolve) => {
      waiters.push(resolve)
    }),
    release: (count = 1) => {
      for (let i = 0; i < count; i++) {
        waiters.shift()?.()
      }
    }
  }
}

describe('createInlineQueuePool', () => {
  it('limits concurrent task execution', async () => {
    let active = 0
    let maxActive = 0
    const gate = createGate()

    const pool = createInlineQueuePool(2)

    for (let i = 0; i < 4; i++) {
      pool.schedule(async () => {
        active++
        maxActive = Math.max(maxActive, active)
        await gate.wait()
        active--
      })
    }

    await vi.waitFor(() => {
      expect(maxActive).toBe(2)
    })
    expect(pool.getPendingCount()).toBe(2)

    gate.release(2)
    await vi.waitFor(() => {
      expect(maxActive).toBe(2)
      expect(pool.getPendingCount()).toBe(0)
    })

    gate.release(2)
    await vi.waitFor(() => {
      expect(pool.getActiveCount()).toBe(0)
    })
  })

  it('logs and continues when a task fails', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const pool = createInlineQueuePool(1)

    pool.schedule(async () => {
      throw new Error('boom')
    })
    pool.schedule(async () => {
      // no-op success
    })

    await vi.waitFor(() => {
      expect(pool.getActiveCount()).toBe(0)
      expect(pool.getPendingCount()).toBe(0)
    })

    expect(errorSpy).toHaveBeenCalled()
    errorSpy.mockRestore()
  })
})
