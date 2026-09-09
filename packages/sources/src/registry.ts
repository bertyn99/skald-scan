import type { MangaSource } from './interface'

/** Kind of a Source: nature of the origin, not reachability. */
export type SourceKind = 'content' | 'metadata'

/** @deprecated Use SourceKind. Kept so older register() calls compile during the cut. */
export type SourcePriority = 'FULL' | 'METADATA'

function kindFromOptions(options: {
  kind?: SourceKind
  priority?: SourcePriority
}): SourceKind {
  if (options.kind) return options.kind
  if (options.priority === 'METADATA') return 'metadata'
  return 'content'
}

interface RegistryEntry {
  source: MangaSource
  kind: SourceKind
  defaultLanguages: readonly string[]
}

export class MangaSourceRegistry {
  private readonly entries = new Map<string, RegistryEntry>()

  register(
    source: MangaSource,
    options: {
      kind?: SourceKind
      priority?: SourcePriority
      defaultLanguages?: readonly string[]
    } = {}
  ): void {
    if (!source.id) {
      throw new Error('MangaSource must have a non-empty id')
    }
    this.entries.set(source.id, {
      source,
      kind: kindFromOptions(options),
      defaultLanguages: options.defaultLanguages ?? ['en']
    })
  }

  get(id: string): MangaSource | undefined {
    return this.entries.get(id)?.source
  }

  require(id: string): MangaSource {
    const source = this.get(id)
    if (!source) {
      throw new Error(`Source not registered: ${id}`)
    }
    return source
  }

  has(id: string): boolean {
    return this.entries.has(id)
  }

  get size(): number {
    return this.entries.size
  }

  list(): MangaSource[] {
    return [...this.entries.values()].map(entry => entry.source)
  }

  /** Content Sources first, then Metadata Sources, registration order within a kind. */
  listByKind(): MangaSource[] {
    return [...this.entries.values()]
      .map((entry, index) => ({ entry, index }))
      .sort((a, b) => {
        const pa = a.entry.kind === 'content' ? 0 : 1
        const pb = b.entry.kind === 'content' ? 0 : 1
        if (pa !== pb) return pa - pb
        return a.index - b.index
      })
      .map(({ entry }) => entry.source)
  }

  /** @deprecated Use listByKind */
  listByPriority(): MangaSource[] {
    return this.listByKind()
  }

  kindOf(id: string): SourceKind | undefined {
    return this.entries.get(id)?.kind
  }

  defaultLanguagesOf(id: string): readonly string[] | undefined {
    return this.entries.get(id)?.defaultLanguages
  }

  /** @deprecated Use kindOf. FULL = content, METADATA = metadata. */
  priorityOf(id: string): SourcePriority | undefined {
    const kind = this.kindOf(id)
    if (kind === 'content') return 'FULL'
    if (kind === 'metadata') return 'METADATA'
    return undefined
  }

  ids(): string[] {
    return [...this.entries.keys()]
  }
}

export type BuiltinFactoryContext = {
  fetch?: typeof fetch
}

type BuiltinFactory = (ctx: BuiltinFactoryContext) => MangaSource

export interface BuiltinSources {
  factories: ReadonlyArray<{
    id: string
    kind: SourceKind
    defaultLanguages: readonly string[]
    create: BuiltinFactory
  }>
}

export function createDefaultRegistry(
  builtins: BuiltinSources,
  ctx: BuiltinFactoryContext = {}
): MangaSourceRegistry {
  const registry = new MangaSourceRegistry()
  for (const { id, kind, defaultLanguages, create } of builtins.factories) {
    try {
      const source = create(ctx)
      registry.register(source, { kind, defaultLanguages })
    } catch (err) {
      console.warn(`[registry] Failed to instantiate source "${id}":`, String(err))
    }
  }
  return registry
}
