import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const readerRoot = join(dirname(fileURLToPath(import.meta.url)), '../..')

describe('reader service worker updates', () => {
  const source = readFileSync(join(readerRoot, 'app/sw.ts'), 'utf8')

  it('auto-activates per vite-pwa injectManifest autoUpdate', () => {
    expect(source).toContain('self.skipWaiting()')
    expect(source).toContain('clientsClaim()')
  })

  it('reloads open PWA windows when a new worker activates', () => {
    expect(source).toContain("self.addEventListener('activate'")
    expect(source).toContain('windowClient.navigate(windowClient.url)')
  })

  it('does not CacheFirst the service worker script', () => {
    expect(source).toContain("!url.pathname.endsWith('/sw.js')")
  })
})

describe('vite-pwa nuxt autoUpdate config', () => {
  const config = readFileSync(join(readerRoot, 'nuxt.config.ts'), 'utf8')

  it('registers autoUpdate and refuses to cache sw.js at the edge', () => {
    expect(config).toContain("registerType: 'autoUpdate'")
    expect(config).toContain('periodicSyncForUpdates: 60')
    expect(config).toContain("'/sw.js'")
    expect(config).toContain('no-cache, no-store, must-revalidate')
  })
})
