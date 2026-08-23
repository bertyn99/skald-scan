import { dashboardApi } from './dashboardApi'

export type MemberCatalogTransport = {
  isMember: boolean
  request: <T>(path: string, opts?: Record<string, unknown>) => Promise<T>
}

export function createMemberCatalog(transport: MemberCatalogTransport) {
  return {
    async listLibrary(query?: Record<string, unknown>) {
      if (!transport.isMember) {
        return { manga: [] as unknown[] }
      }
      return transport.request<{ manga: unknown[] }>(dashboardApi('/my-library'), { query })
    },

    async libraryStatus(mangaId: string) {
      if (!transport.isMember) {
        return { saved: false }
      }
      return transport.request<{ saved: boolean }>(dashboardApi(`/my-library/${mangaId}`))
    },

    async addToLibrary(mangaId: string) {
      if (!transport.isMember) {
        return
      }
      await transport.request(dashboardApi(`/my-library/${mangaId}`), { method: 'POST' })
    },

    async removeFromLibrary(mangaId: string) {
      if (!transport.isMember) {
        return
      }
      await transport.request(dashboardApi(`/my-library/${mangaId}`), { method: 'DELETE' })
    },

    async listProgress<T = { items: unknown[] }>() {
      if (!transport.isMember) {
        return { items: [] } as T
      }
      return transport.request<T>(dashboardApi('/reading-progress'))
    },

    async getProgress<T>(mangaId: string): Promise<T | null> {
      if (!transport.isMember) {
        return null
      }
      return transport.request<T>(
        dashboardApi(`/reading-progress/${encodeURIComponent(mangaId)}`)
      )
    },

    async listEngagement(mangaIds: string[]) {
      if (!transport.isMember || mangaIds.length === 0) {
        return { items: [] as Array<{ mangaId: string, likedByMe: boolean }> }
      }
      const params = new URLSearchParams({ mangaIds: mangaIds.join(',') })
      return transport.request<{ items: Array<{ mangaId: string, likedByMe: boolean }> }>(
        `${dashboardApi('/me/engagement')}?${params.toString()}`
      )
    },

    async like(mangaId: string) {
      if (!transport.isMember) {
        return null
      }
      return transport.request<{ liked: boolean, likeCount: number }>(
        dashboardApi(`/manga/${mangaId}/like`),
        { method: 'POST' }
      )
    },

    async unlike(mangaId: string) {
      if (!transport.isMember) {
        return null
      }
      return transport.request<{ liked: boolean, likeCount: number }>(
        dashboardApi(`/manga/${mangaId}/like`),
        { method: 'DELETE' }
      )
    }
  }
}
