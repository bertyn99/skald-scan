// Registry for manga sources.
//
// A `MangaSourceRegistry` holds a collection of `MangaSource` adapters keyed by
// their `id`. It lets the orchestrator (and direct callers) discover sources
// by id, iterate them in priority order, and inspect which adapters claim to
// provide chapters vs. metadata-only.
//
// `createDefaultRegistry()` returns a registry pre-populated with every
// built-in source adapter, ordered by capability: full-data sources first
// (those that can return chapters+pages), metadata-only sources last.

import type { MangaSource } from './interface'

/**
 * Priority band for a source. Higher-priority sources are tried first by the
 * orchestrator. As a rule of thumb:
 *   - `FULL`     → can search, fetch manga, list chapters, and return pages.
 *   - `METADATA` → catalog only (e.g. AniList). Throws NOT_FOUND for chapters/pages.
 */
export type SourcePriority = 'FULL' | 'METADATA'

/** Internal registry record. */
interface RegistryEntry {
  source: MangaSource
  priority: SourcePriority
}

/**
 * Registry for manga sources. Allows registering, discovering, and
 * retrieving source providers by ID.
 *
 * @example
 * ```ts
 * const registry = new MangaSourceRegistry()
 * registry.register(new MangaDexSource(), { priority: 'FULL' })
 * const source = registry.get('mangadex')
 * ```
 */
export class MangaSourceRegistry {
  private readonly entries = new Map<string, RegistryEntry>()

  /**
   * Register a source. Re-registering the same id replaces the previous entry.
   *
   * @param source - The MangaSource adapter to register.
   * @param options - Optional `{ priority }`. Defaults to `'FULL'`.
   * @throws {Error} If `source.id` is empty.
   */
  register(source: MangaSource, options: { priority?: SourcePriority } = {}): void {
    if (!source.id) {
      throw new Error('MangaSource must have a non-empty id')
    }
    this.entries.set(source.id, {
      source,
      priority: options.priority ?? 'FULL',
    })
  }

  /**
   * Get a source by id, or `undefined` if not registered.
   *
   * @param id - The source id (e.g. `'mangadex'`).
   * @returns The source, or `undefined`.
   */
  get(id: string): MangaSource | undefined {
    return this.entries.get(id)?.source
  }

  /**
   * Get a source by id, throwing if missing.
   *
   * @param id - The source id.
   * @returns The source.
   * @throws {Error} If no source is registered under `id`.
   */
  require(id: string): MangaSource {
    const source = this.get(id)
    if (!source) {
      throw new Error(`Source not registered: ${id}`)
    }
    return source
  }

  /**
   * Returns `true` if a source with this id is registered.
   *
   * @param id - The source id.
   */
  has(id: string): boolean {
    return this.entries.has(id)
  }

  /** Number of registered sources. */
  get size(): number {
    return this.entries.size
  }

  /**
   * List all registered sources in registration order.
   *
   * @returns Array of MangaSource instances.
   */
  list(): MangaSource[] {
    return [...this.entries.values()].map(entry => entry.source)
  }

  /**
   * List all registered sources ordered by priority band
   * (`FULL` before `METADATA`), preserving registration order within a band.
   *
   * @returns Array of MangaSource instances.
   */
  listByPriority(): MangaSource[] {
    return [...this.entries.values()]
      .map((entry, index) => ({ entry, index }))
      .sort((a, b) => {
        const pa = a.entry.priority === 'FULL' ? 0 : 1
        const pb = b.entry.priority === 'FULL' ? 0 : 1
        if (pa !== pb) return pa - pb
        return a.index - b.index
      })
      .map(({ entry }) => entry.source)
  }

  /**
   * Returns the priority band for a registered source.
   *
   * @param id - The source id.
   * @returns The priority, or `undefined` if not registered.
   */
  priorityOf(id: string): SourcePriority | undefined {
    return this.entries.get(id)?.priority
  }

  /** List all registered source ids. */
  ids(): string[] {
    return [...this.entries.keys()]
  }
}

/**
 * Lazy constructors for built-in sources. Importing every provider at module
 * load time is wasteful for callers that only need one or two; the registry
 * factory below instantiates each source on first use.
 *
 * Each entry is `[id, priority, factory]`.
 */
type BuiltinFactory = () => MangaSource

/** Build the list of built-in source factories. Defined later to avoid circular imports. */
export interface BuiltinSources {
  factories: ReadonlyArray<{ id: string; priority: SourcePriority; create: BuiltinFactory }>
}

/**
 * Creates a registry with all built-in sources registered.
 * Sources are ordered by priority: full-data sources first, metadata-only last.
 *
 * @param builtins - Lazy factories for the built-in sources.
 * @returns A new `MangaSourceRegistry` with every built-in source instantiated.
 */
export function createDefaultRegistry(builtins: BuiltinSources): MangaSourceRegistry {
  const registry = new MangaSourceRegistry()
  for (const { id, priority, create } of builtins.factories) {
    try {
      const source = create()
      registry.register(source, { priority })
    } catch (err) {
      // A single broken factory (e.g. misconfigured env) must not take down
      // the whole registry — log and skip so callers still get the others.
      console.warn(`[registry] Failed to instantiate source "${id}":`, String(err))
    }
  }
  return registry
}
