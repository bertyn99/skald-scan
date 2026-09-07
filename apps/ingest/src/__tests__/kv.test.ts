import { createStorage } from 'unstorage'
import memory from 'unstorage/drivers/memory'
import { describe, expect, it } from 'vitest'

import { kvBindingFromStorage } from '../kv.ts'

describe('kvBindingFromStorage', () => {
  it('stores text, json, and ttl the same way Worker KV is used', async () => {
    const kv = kvBindingFromStorage(createStorage({ driver: memory() }))

    await kv.put('cooldown', JSON.stringify({ blockedUntil: 1 }), { expirationTtl: 60 })
    await expect(kv.get('cooldown', 'text')).resolves.toBe('{"blockedUntil":1}')
    await expect(kv.get('cooldown', { type: 'json' })).resolves.toEqual({ blockedUntil: 1 })

    await kv.delete('cooldown')
    await expect(kv.get('cooldown', 'text')).resolves.toBeNull()
  })
})
