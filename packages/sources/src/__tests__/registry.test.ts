import { describe, expect, it } from 'vitest'
import { MangaSourceRegistry, createDefaultRegistry, type BuiltinSources } from '../registry'
import type { MangaSource } from '../interface'

function createMockSource(id: string, name = id): MangaSource {
  return {
    id,
    name,
    searchManga: async () => ({ data: [], total: 0 }),
    getManga: async () => ({}) as never,
    getMangaChapters: async () => ({ data: [], total: 0 }),
    getChapterPages: async () => []
  }
}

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

describe('MangaSourceRegistry.size / ids', () => {
  it('tracks size', () => {
    const reg = new MangaSourceRegistry()
    expect(reg.size).toBe(0)
    reg.register(createMockSource('a'))
    reg.register(createMockSource('b'))
    expect(reg.size).toBe(2)
  })

  it('lists ids in registration order', () => {
    const reg = new MangaSourceRegistry()
    reg.register(createMockSource('first'))
    reg.register(createMockSource('second'))
    reg.register(createMockSource('third'))
    const list = reg.list()
    expect(list.map(s => s.id)).toEqual(['first', 'second', 'third'])
  })
})

describe('MangaSourceRegistry.listByKind()', () => {
  it('Content Sources come before Metadata Sources', () => {
    const reg = new MangaSourceRegistry()
    reg.register(createMockSource('meta1'), { kind: 'metadata' })
    reg.register(createMockSource('full1'), { kind: 'content' })
    reg.register(createMockSource('meta2'), { kind: 'metadata' })
    reg.register(createMockSource('full2'), { kind: 'content' })

    const ordered = reg.listByKind()
    const ids = ordered.map(s => s.id)
    const firstMetaIdx = ids.indexOf('meta1')
    const lastFullIdx = Math.max(ids.indexOf('full1'), ids.indexOf('full2'))
    expect(lastFullIdx).toBeLessThan(firstMetaIdx)
  })

  it('preserves registration order within same kind', () => {
    const reg = new MangaSourceRegistry()
    reg.register(createMockSource('full_a'), { kind: 'content' })
    reg.register(createMockSource('full_b'), { kind: 'content' })
    reg.register(createMockSource('full_c'), { kind: 'content' })

    const ordered = reg.listByKind()
    expect(ordered.map(s => s.id)).toEqual(['full_a', 'full_b', 'full_c'])
  })

  it('defaults to content when kind is not specified', () => {
    const reg = new MangaSourceRegistry()
    reg.register(createMockSource('meta'), { kind: 'metadata' })
    reg.register(createMockSource('default'))

    const ordered = reg.listByKind()
    expect(ordered[0]!.id).toBe('default')
  })
})

describe('MangaSourceRegistry.kindOf()', () => {
  it('returns the Source kind', () => {
    const reg = new MangaSourceRegistry()
    reg.register(createMockSource('full'), { kind: 'content' })
    reg.register(createMockSource('meta'), { kind: 'metadata' })
    expect(reg.kindOf('full')).toBe('content')
    expect(reg.kindOf('meta')).toBe('metadata')
    expect(reg.kindOf('nonexistent')).toBeUndefined()
  })
})

describe('createDefaultRegistry()', () => {
  it('registers all built-in sources', () => {
    const builtins: BuiltinSources = {
      factories: [
        { id: 'test1', kind: 'content', defaultLanguages: ['en'], create: () => createMockSource('test1') },
        { id: 'test2', kind: 'metadata', defaultLanguages: ['en'], create: () => createMockSource('test2') }
      ]
    }
    const reg = createDefaultRegistry(builtins)
    expect(reg.size).toBe(2)
    expect(reg.has('test1')).toBe(true)
    expect(reg.has('test2')).toBe(true)
  })

  it('skips broken factories without failing the whole registry', () => {
    const builtins: BuiltinSources = {
      factories: [
        { id: 'good', kind: 'content', defaultLanguages: ['en'], create: () => createMockSource('good') },
        {
          id: 'bad',
          kind: 'content',
          defaultLanguages: ['en'],
          create: () => {
            throw new Error('factory failed')
          }
        }
      ]
    }
    const reg = createDefaultRegistry(builtins)
    expect(reg.size).toBe(1)
    expect(reg.has('good')).toBe(true)
    expect(reg.has('bad')).toBe(false)
  })
})
