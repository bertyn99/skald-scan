import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import { useOfflineCache } from '~/composables/useOfflineCache'

const { useUserSessionMock } = vi.hoisted(() => ({
  useUserSessionMock: vi.fn()
}))

mockNuxtImport('useUserSession', () => useUserSessionMock)

beforeEach(() => {
  useUserSessionMock.mockReset()
  useUserSessionMock.mockReturnValue({
    loggedIn: ref(false),
    ready: ref(true),
    user: ref(null),
    session: ref(null),
    signOut: vi.fn(),
    fetchSession: vi.fn()
  })
})

describe('useOfflineCache auth gates', () => {
  it('rejects cacheChapter when signed out', async () => {
    const { cacheChapter } = useOfflineCache()

    await expect(cacheChapter('m1', 'c1')).rejects.toThrow('Sign in required')
  })

  it('passes the auth gate when signed in', async () => {
    useUserSessionMock.mockReturnValue({
      loggedIn: ref(true),
      ready: ref(true),
      user: ref({ id: 'user-1', role: 'reader' }),
      session: ref({ id: 'session-1', userId: 'user-1' }),
      signOut: vi.fn(),
      fetchSession: vi.fn()
    })

    const { cacheChapter } = useOfflineCache()

    await expect(cacheChapter('m1', 'c1')).rejects.toThrow('Offline storage is unavailable')
  })

  it('rejects cacheChapters when signed out', async () => {
    const { cacheChapters } = useOfflineCache()

    await expect(cacheChapters('m1', ['c1', 'c2'])).rejects.toThrow('Sign in required')
  })
})
