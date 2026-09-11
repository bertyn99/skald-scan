import { describe, expect, it } from 'vitest'

import { pageImageSizes } from '../utils/page-image-modifiers'

describe('pageImageSizes', () => {
  it('omits sizes offline so the Cache API key stays a single w=800 URL', () => {
    expect(pageImageSizes({ offline: true, maxWidth: 800 })).toBeUndefined()
  })

  it('names breakpoints so Nuxt Image does not treat 100vw as a 1px screen', () => {
    expect(pageImageSizes({ offline: false, maxWidth: 400 })).toBe('xs:100vw')
    expect(pageImageSizes({ offline: false, maxWidth: 800 })).toBe('xs:100vw sm:100vw')
    expect(pageImageSizes({ offline: false, maxWidth: 1200 })).toBe('xs:100vw sm:100vw lg:100vw')
  })
})
