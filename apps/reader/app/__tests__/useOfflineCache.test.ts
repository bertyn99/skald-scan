import { describe, expect, it, vi, beforeEach } from 'vitest'
import { ref } from 'vue'
import type * as offlineDb from '~/utils/offline-cache-db'

vi.mock('~/utils/offline-cache-db', async () => {
  const actual = await vi.importActual<typeof offlineDb>('~/utils/offline-cache-db')
  return {
    ...actual,
    dbGetAll: vi.fn(async () => []),
    dbPut: vi.fn(async () => {}),
    dbDelete: vi.fn(async () => {}),
    dbClear: vi.fn(async () => {})
  }
})

const loggedIn = ref(false)

vi.mock('@vueuse/core', () => ({
  useOnline: () => ref(true)
}))

describe('useOfflineCache auth gates', () => {
  beforeEach(() => {
    loggedIn.value = false
    vi.stubGlobal('useAuthSession', () => ({ loggedIn }))
    vi.stubGlobal('onMounted', (fn: () => void) => fn())
    vi.stubGlobal('ref', ref)
    vi.stubGlobal('caches', undefined)
  })

  it('rejects cacheChapter when guest', async () => {
    vi.resetModules()
    const { useOfflineCache } = await import('../composables/useOfflineCache')
    const { cacheChapter } = useOfflineCache()

    await expect(cacheChapter('m1', 'c1')).rejects.toThrow('Sign in required')
  })
})

describe('service worker registration', () => {
  it('does not register sw.js from useOfflineCache source', async () => {
    const { readFile } = await import('node:fs/promises')
    const source = await readFile(new URL('../composables/useOfflineCache.ts', import.meta.url), 'utf8')
    expect(source).not.toContain('register(\'/sw.js\'')
    expect(source).not.toContain('registerServiceWorker')
  })
})
