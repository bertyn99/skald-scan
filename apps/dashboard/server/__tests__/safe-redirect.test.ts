import { describe, expect, it } from 'vitest'

import { safeInternalPath } from '../utils/safe-redirect'

describe('safeInternalPath', () => {
  it('allows same-origin relative paths', () => {
    expect(safeInternalPath('/library', '/')).toBe('/library')
    expect(safeInternalPath('/manga/abc?x=1', '/')).toBe('/manga/abc?x=1')
  })

  it('rejects open redirects', () => {
    expect(safeInternalPath('//evil.example', '/')).toBe('/')
    expect(safeInternalPath('https://evil.example', '/fallback')).toBe('/fallback')
    expect(safeInternalPath('http://evil.example/path', '/')).toBe('/')
  })

  it('falls back for non-strings and non-absolute paths', () => {
    expect(safeInternalPath(undefined, '/home')).toBe('/home')
    expect(safeInternalPath(null, '/home')).toBe('/home')
    expect(safeInternalPath('library', '/home')).toBe('/home')
    expect(safeInternalPath('  ', '/home')).toBe('/home')
  })
})
