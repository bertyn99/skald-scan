import {
  BUILTIN_SOURCES,
  createDefaultRegistry,
  SourceOrchestrator,
  type MangaSource,
  type MangaSourceRegistry
} from '@skald-scan/sources'

// Singleton registry — all 13 providers instantiated once per worker isolate.
let _registry: MangaSourceRegistry | null = null
let _orchestrator: SourceOrchestrator | null = null

/**
 * Returns the singleton source registry.
 * Lazily instantiates all 13 built-in providers on first call.
 */
export function getSourceRegistry(): MangaSourceRegistry {
  if (!_registry) {
    _registry = createDefaultRegistry(BUILTIN_SOURCES)
  }
  return _registry
}

/**
 * Get a specific source by ID. Throws if not registered.
 * Use this for direct source access (routine sync, page download).
 */
export function getSource(sourceId: string): MangaSource {
  return getSourceRegistry().require(sourceId)
}

/**
 * Returns the singleton SourceOrchestrator.
 * Use this ONLY for fallback discovery (DMCA recovery, cross-source search).
 * Routine sync should use getSource() directly — we already know the sourceId.
 */
export function getSourceOrchestrator(): SourceOrchestrator {
  if (!_orchestrator) {
    _orchestrator = new SourceOrchestrator(getSourceRegistry())
  }
  return _orchestrator
}
