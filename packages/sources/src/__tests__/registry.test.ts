import { describe, it, expect } from 'vitest'
import { MangaSourceRegistry, createDefaultRegistry, type SourcePriority, type BuiltinSources } from '../registry'
import type { MangaSource } from '../interface'

// ─── Mock helpers ──────────────────────────────────────────────────────────

function createMockSource(id: string, name = id): MangaSource {
  return {
    id,
    name,
    searchManga: async () => ({ data: [], total: 0 }),
    getManga: async () => ({}) as never,
    getMangaChapters: async () => ({ data: [], total: 0 }),
    getChapterPages: async () => [],
  }
}

// ─── register() + get() ────────────────────────────────────────────────────

describe('MangaSourceRegistry.register()', () => {
  it('registers and retrieves a source', () => {
    const reg = new MangaSourceRegistry()
    const source = createMockSource('mangadex', 'MangaDex')
    reg.register(source)
    expect(reg.get('mangadex')).toBe(source)
  })

  it('re-registering replaces the previous entry', () => {
    const reg = new MangaSourceRegistry()
    const source1 = createMockSource('test', 'Test1')
    const source2 = createMockSource('test', 'Test2')
    reg.register(source1)
    reg.register(source2)
    expect(reg.get('test')).toBe(source2)
  })

  it('throws for empty id', () => {
    const reg = new MangaSourceRegistry()
    const bad = createMockSource('', 'Empty')
    expect(() => reg.register(bad)).toThrow('non-empty id')
  })
})

// ─── get() / require() / has() ─────────────────────────────────────────────

describe('MangaSourceRegistry.get() / require() / has()', () => {
  const reg = new MangaSourceRegistry()
  const source = createMockSource('test', 'Test')
  reg.register(source)

  it('get() returns registered source', () => {
    expect(reg.get('test')).toBe(source)
  })

  it('get() returns undefined for unregistered', () => {
    expect(reg.get('nonexistent')).toBeUndefined()
  })

  it('require() returns registered source', () => {
    expect(reg.require('test')).toBe(source)
  })

  it('require() throws for unregistered', () => {
    expect(() => reg.require('nonexistent')).toThrow('not registered')
  })

  it('has() returns true/false', () => {
    expect(reg.has('test')).toBe(true)
    expect(reg.has('nonexistent')).toBe(false)
  })
})

// ─── size / ids ───────────────────────────────────────────────────────────

describe('MangaSourceRegistry.size / ids', () => {
  it('tracks size', () => {
    const reg = new MangaSourceRegistry()
    expect(reg.size).toBe(0)
    reg.register(createMockSource('a'))
    reg.register(createMockSource('b'))
    expect(reg.size).toBe(2)
  })

  it('lists ids', () => {
    const reg = new MangaSourceRegistry()
    reg.register(createMockSource('alpha'))
    reg.register(createMockSource('beta'))
    expect(reg.ids().sort()).toEqual(['alpha', 'beta'])
  })
})

// ─── list() ───────────────────────────────────────────────────────────────

describe('MangaSourceRegistry.list()', () => {
  it('returns sources in registration order', () => {
    const reg = new MangaSourceRegistry()
    reg.register(createMockSource('first'))
    reg.register(createMockSource('second'))
    reg.register(createMockSource('third'))
    const list = reg.list()
    expect(list.map(s => s.id)).toEqual(['first', 'second', 'third'])
  })
})

// ─── listByPriority() ─────────────────────────────────────────────────────

describe('MangaSourceRegistry.listByPriority()', () => {
  it('FULL sources come before METADATA', () => {
    const reg = new MangaSourceRegistry()
    reg.register(createMockSource('meta1'), { priority: 'METADATA' })
    reg.register(createMockSource('full1'), { priority: 'FULL' })
    reg.register(createMockSource('meta2'), { priority: 'METADATA' })
    reg.register(createMockSource('full2'), { priority: 'FULL' })

    const ordered = reg.listByPriority()
    const ids = ordered.map(s => s.id)
    // All FULL sources before all METADATA
    const firstMetaIdx = ids.indexOf('meta1')
    const lastFullIdx = Math.max(ids.indexOf('full1'), ids.indexOf('full2'))
    expect(lastFullIdx).toBeLessThan(firstMetaIdx)
  })

  it('preserves registration order within same priority', () => {
    const reg = new MangaSourceRegistry()
    reg.register(createMockSource('full_a'), { priority: 'FULL' })
    reg.register(createMockSource('full_b'), { priority: 'FULL' })
    reg.register(createMockSource('full_c'), { priority: 'FULL' })

    const ordered = reg.listByPriority()
    expect(ordered.map(s => s.id)).toEqual(['full_a', 'full_b', 'full_c'])
  })

  it('defaults to FULL when priority not specified', () => {
    const reg = new MangaSourceRegistry()
    reg.register(createMockSource('meta'), { priority: 'METADATA' })
    reg.register(createMockSource('default'))  // no priority option

    const ordered = reg.listByPriority()
    expect(ordered[0]!.id).toBe('default') // FULL before METADATA
  })
})

// ─── priorityOf() ─────────────────────────────────────────────────────────

describe('MangaSourceRegistry.priorityOf()', () => {
  it('returns the priority band', () => {
    const reg = new MangaSourceRegistry()
    reg.register(createMockSource('full'), { priority: 'FULL' })
    reg.register(createMockSource('meta'), { priority: 'METADATA' })
    expect(reg.priorityOf('full')).toBe('FULL')
    expect(reg.priorityOf('meta')).toBe('METADATA')
    expect(reg.priorityOf('nonexistent')).toBeUndefined()
  })
})

// ─── createDefaultRegistry() ──────────────────────────────────────────────

describe('createDefaultRegistry()', () => {
  it('registers all built-in sources', () => {
    const builtins: BuiltinSources = {
      factories: [
        { id: 'test1', priority: 'FULL' as SourcePriority, create: () => createMockSource('test1') },
        { id: 'test2', priority: 'METADATA' as SourcePriority, create: () => createMockSource('test2') },
      ],
    }
    const reg = createDefaultRegistry(builtins)
    expect(reg.size).toBe(2)
    expect(reg.has('test1')).toBe(true)
    expect(reg.has('test2')).toBe(true)
  })

  it('skips broken factories without failing the whole registry', () => {
    const builtins: BuiltinSources = {
      factories: [
        { id: 'good', priority: 'FULL' as SourcePriority, create: () => createMockSource('good') },
        {
          id: 'bad',
          priority: 'FULL' as SourcePriority,
          create: () => {
            throw new Error('factory failed')
          },
        },
      ],
    }
    const reg = createDefaultRegistry(builtins)
    expect(reg.size).toBe(1) // only 'good' registered
    expect(reg.has('good')).toBe(true)
    expect(reg.has('bad')).toBe(false)
  })
})
