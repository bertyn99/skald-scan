import { describe, expect, it, vi } from 'vitest'

import { createMemberCatalog } from '../utils/member-catalog'

describe('createMemberCatalog', () => {
  it('skips Library, Like, and progress calls for a Guest', async () => {
    const request = vi.fn()
    const catalog = createMemberCatalog({ isMember: false, request })

    await expect(catalog.listLibrary()).resolves.toEqual({ manga: [] })
    await expect(catalog.libraryStatus('m1')).resolves.toEqual({ saved: false })
    await expect(catalog.listProgress()).resolves.toEqual({ items: [] })
    await expect(catalog.getProgress('m1')).resolves.toBeNull()
    await expect(catalog.listEngagement(['m1'])).resolves.toEqual({ items: [] })
    await expect(catalog.like('m1')).resolves.toBeNull()
    await catalog.addToLibrary('m1')

    expect(request).not.toHaveBeenCalled()
  })

  it('loads Library for a Member', async () => {
    const request = vi.fn().mockResolvedValue({ manga: [{ id: 'm1' }] })
    const catalog = createMemberCatalog({ isMember: true, request })

    await expect(catalog.listLibrary({ lang: 'en' })).resolves.toEqual({
      manga: [{ id: 'm1' }]
    })
    expect(request).toHaveBeenCalledWith('/api/proxy/api/my-library', { query: { lang: 'en' } })
  })
})
