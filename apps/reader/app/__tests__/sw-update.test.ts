import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

describe('reader service worker updates', () => {
  const source = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '../sw.ts'),
    'utf8'
  )

  it('activates a waiting worker so installed PWAs can leave the previous deploy', () => {
    expect(source).toContain('self.skipWaiting()')
    expect(source).toContain('clientsClaim()')
  })

  it('does not CacheFirst the service worker script', () => {
    expect(source).toContain("!url.pathname.endsWith('/sw.js')")
  })
})
