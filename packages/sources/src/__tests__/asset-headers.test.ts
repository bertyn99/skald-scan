import { describe, expect, it } from 'vitest'

import { assetHeaders } from '../asset-headers'
import { BROWSER_USER_AGENT, SKALD_USER_AGENT } from '../http'

describe('assetHeaders', () => {
  it('sets chapter-directory Referer and browser UA for official.lowee.us pages', () => {
    const headers = assetHeaders('https://official.lowee.us/manga/Eleceed/0001-003.png')
    expect(headers.Referer).toBe('https://official.lowee.us/manga/Eleceed/0001')
    expect(headers['User-Agent']).toBe(BROWSER_USER_AGENT)
  })

  it('sets chapter-directory Referer for scans.lastation.us pages', () => {
    const headers = assetHeaders('https://scans.lastation.us/manga/example/0401.5-001.png')
    expect(headers.Referer).toBe('https://scans.lastation.us/manga/example/0401.5')
    expect(headers['User-Agent']).toBe(BROWSER_USER_AGENT)
  })

  it('uses weebcentral.com Referer and browser UA for comicknew.pictures pages', () => {
    const headers = assetHeaders(
      'https://cdn1.comicknew.pictures/00-jujutsu-kaisen/30_269.0/en/5ebf6f41/5.webp'
    )
    expect(headers.Referer).toBe('https://weebcentral.com/')
    expect(headers['User-Agent']).toBe(BROWSER_USER_AGENT)
  })

  it('uses comick.art Referer for ComicK-listed comicknew.pictures pages', () => {
    const headers = assetHeaders(
      'https://cdn1.comicknew.pictures/ascendance-of-a-bookworm-part-4-official/0_1/en/6f2081b8/2.webp',
      { sourceId: 'comick' }
    )
    expect(headers.Referer).toBe('https://comick.art/')
    expect(headers['User-Agent']).toBe(BROWSER_USER_AGENT)
  })

  it('uses comick.art Referer for ComicK cover thumbnails on comicknew.pictures', () => {
    const headers = assetHeaders(
      'https://cdn1.comicknew.pictures/ascendance-of-a-bookworm-part-4-official/covers/ec809bee.webp'
    )
    expect(headers.Referer).toBe('https://comick.art/')
  })

  it('keeps weebcentral.com Referer for the site origin', () => {
    const headers = assetHeaders('https://weebcentral.com/assets/cover.webp')
    expect(headers.Referer).toBe('https://weebcentral.com/')
    expect(headers['User-Agent']).toBe(BROWSER_USER_AGENT)
  })

  it('keeps Skald UA for unrelated CDNs', () => {
    const headers = assetHeaders('https://uploads.mangadex.org/covers/abc.jpg')
    expect(headers['User-Agent']).toBe(SKALD_USER_AGENT)
  })

  it('does not leak MangaHere Cookie or Referer to spoofed hostnames', () => {
    const headers = assetHeaders('https://evil-mangahere.attacker.com/cover.jpg')
    expect(headers.Cookie).toBeUndefined()
    expect(headers.Referer).toBe('https://evil-mangahere.attacker.com/')
    expect(headers['User-Agent']).toBe(SKALD_USER_AGENT)
  })
})
