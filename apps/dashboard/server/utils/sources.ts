import {
  createSources,
  IDENTITY_TRUSTED_SOURCE_IDS,
  resolveIngestSourceHopFetch,
  SourceError,
  type SourceDescriptor,
  type Sources
} from '@skald-scan/sources'

let _sources: Sources | null = null

/**
 * Isolate singleton for `@skald-scan/sources`.
 * Worker handlers must use this — do not call createSources() in a route.
 * WeebCentral / FlameComics hop through Coolify ingest when
 * `INGEST_SOURCE_PROXY_URL` + `INGEST_SOURCE_PROXY_SECRET` are set.
 */
export function getSources(): Sources {
  if (!_sources) {
    const fetch = resolveIngestSourceHopFetch()
    _sources = createSources(fetch ? { fetch } : {})
  }
  return _sources
}

export function sourceDescriptor(sourceId: string): SourceDescriptor | null {
  try {
    return getSources().describe(sourceId)
  } catch (err) {
    if (err instanceof SourceError && err.code === 'UNKNOWN_SOURCE') {
      return null
    }
    throw err
  }
}

export function isContentSource(sourceId: string): boolean {
  return sourceDescriptor(sourceId)?.kind === 'content'
}

export function requireRegisteredSource(sourceId: string): void {
  getSources().describe(sourceId)
}

export function isIdentityTrustedSource(sourceId: string): boolean {
  return IDENTITY_TRUSTED_SOURCE_IDS.has(sourceId)
}
