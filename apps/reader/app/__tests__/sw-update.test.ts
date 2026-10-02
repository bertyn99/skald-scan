import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const readerRoot = join(dirname(fileURLToPath(import.meta.url)), '../..')

describe('reader service worker updates', () => {
  const source = readFileSync(join(readerRoot, 'app/sw.ts'), 'utf8')

  it('waits for SKIP_WAITING so the user can apply a new version', () => {
    expect(source).toContain("event.data.type === 'SKIP_WAITING'")
    expect(source).toContain('self.skipWaiting()')
    expect(source).not.toContain('windowClient.navigate')
  })

  it('does not CacheFirst the service worker script', () => {
    expect(source).toContain("!url.pathname.endsWith('/sw.js')")
  })
})

describe('vite-pwa nuxt prompt-for-update config', () => {
  const config = readFileSync(join(readerRoot, 'nuxt.config.ts'), 'utf8')

  it('prompts instead of polling or silent auto-reload', () => {
    expect(config).toContain("registerType: 'prompt'")
    expect(config).not.toContain('periodicSyncForUpdates')
    expect(config).toContain("'/sw.js'")
    expect(config).toContain('no-cache, no-store, must-revalidate')
  })
})
