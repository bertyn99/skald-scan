import { describe, expect, it } from 'vitest'

import { mapLimit } from '../map-limit.ts'

describe('mapLimit', () => {
  it('caps in-flight work', async () => {
    let inFlight = 0
    let max = 0
    await mapLimit([1, 2, 3, 4], 2, async () => {
      inFlight++
      max = Math.max(max, inFlight)
      await new Promise(resolve => setTimeout(resolve, 15))
      inFlight--
    })
    expect(max).toBe(2)
  })
})
