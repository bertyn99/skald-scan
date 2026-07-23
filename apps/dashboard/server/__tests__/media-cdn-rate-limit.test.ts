import { describe, expect, it } from 'vitest'

import {
  assertMediaTransformAllowed,
  MemoryMediaTransformRateLimitStore
} from '../utils/media-cdn-rate-limit'

describe('media transform rate limit', () => {
  it('allows up to the configured window then rejects', async () => {
    const store = new MemoryMediaTransformRateLimitStore()

    await assertMediaTransformAllowed(store, '1.1.1.1', 2)
    await assertMediaTransformAllowed(store, '1.1.1.1', 2)

    await expect(assertMediaTransformAllowed(store, '1.1.1.1', 2)).rejects.toMatchObject({
      statusCode: 429
    })
  })

  it('isolates clients', async () => {
    const store = new MemoryMediaTransformRateLimitStore()
    await assertMediaTransformAllowed(store, 'a', 1)
    await expect(assertMediaTransformAllowed(store, 'a', 1)).rejects.toMatchObject({ statusCode: 429 })
    await assertMediaTransformAllowed(store, 'b', 1)
  })
})
