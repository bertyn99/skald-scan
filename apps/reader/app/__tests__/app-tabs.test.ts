import { describe, expect, it } from 'vitest'

import { isAppTabActive, showAppTabBar } from '../utils/app-tabs'

describe('isAppTabActive', () => {
  it('marks Home only on the discover root', () => {
    expect(isAppTabActive('/', '/')).toBe(true)
    expect(isAppTabActive('/browse', '/')).toBe(false)
  })

  it('keeps catalog surfaces on Browse', () => {
    expect(isAppTabActive('/browse', '/browse')).toBe(true)
    expect(isAppTabActive('/manga/abc', '/browse')).toBe(true)
    expect(isAppTabActive('/search', '/browse')).toBe(true)
    expect(isAppTabActive('/library', '/browse')).toBe(false)
  })

  it('groups member hubs under Profile', () => {
    expect(isAppTabActive('/profile', '/profile')).toBe(true)
    expect(isAppTabActive('/shelf', '/profile')).toBe(true)
    expect(isAppTabActive('/downloads', '/profile')).toBe(true)
    expect(isAppTabActive('/auth/sign-in', '/profile')).toBe(true)
    expect(isAppTabActive('/propose', '/profile')).toBe(true)
    expect(isAppTabActive('/reports', '/profile')).toBe(true)
  })
})

describe('showAppTabBar', () => {
  it('hides the bar on the fullscreen reader and auth forms', () => {
    expect(showAppTabBar('/read/m1/c1')).toBe(false)
    expect(showAppTabBar('/auth/sign-in')).toBe(false)
    expect(showAppTabBar('/browse')).toBe(true)
  })
})
