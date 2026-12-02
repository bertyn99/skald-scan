import { useRuntimeConfig } from 'nitropack/runtime'
import type { MangaListItem, MangaListResponse } from '@skald-scan/shared'

const PAGE_SIZE = 100
const MAX_PAGES = 50

export default defineSitemapEventHandler(async () => {
  const config = useRuntimeConfig()
  const dashboardUrl = String(config.public.dashboardUrl).replace(/\/$/, '')
  const urls: Array<{
    loc: string
    lastmod?: Date | string
    images?: Array<{ loc: string, title?: string }>
  }> = []

  let offset = 0
  for (let page = 0; page < MAX_PAGES; page++) {
    let response: MangaListResponse
    try {
      response = await $fetch<MangaListResponse>(`${dashboardUrl}/api/manga`, {
        query: { limit: PAGE_SIZE, offset, sort: 'updated' }
      })
    } catch {
      break
    }

    const items: MangaListItem[] = response.manga ?? []
    if (items.length === 0) {
      break
    }

    for (const item of items) {
      const entry: (typeof urls)[number] = {
        loc: `/manga/${item.id}`,
        lastmod: item.updatedAt ? new Date(item.updatedAt) : undefined
      }
      if (item.coverUrl) {
        entry.images = [{
          loc: `${dashboardUrl}/api/manga/${item.id}/cover`,
          title: item.title
        }]
      }
      urls.push(entry)
    }

    const total = response.total
    offset += items.length
    if (items.length < PAGE_SIZE || (typeof total === 'number' && offset >= total)) {
      break
    }
  }

  return urls
})
