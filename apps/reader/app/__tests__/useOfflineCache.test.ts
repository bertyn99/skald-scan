import { describe, expect, it } from 'vitest'

describe('service worker registration', () => {
  it('does not register sw.js from useOfflineCache source', async () => {
    const { readFile } = await import('node:fs/promises')
    const source = await readFile(new URL('../composables/useOfflineCache.ts', import.meta.url), 'utf8')
    expect(source).not.toContain('register(\'/sw.js\'')
    expect(source).not.toContain('registerServiceWorker')
  })
})
