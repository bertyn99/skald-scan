import {
  createSources,
  IDENTITY_TRUSTED_SOURCE_IDS,
  SourceError,
  type SourceDescriptor,
  type Sources,
  type SourcesConfig
} from '@skald-scan/sources'

let _config: SourcesConfig = {}
let _sources: Sources | null = null

/**
 * Coolify ingest calls this before `getSources()` to inject SOCKS fetch.
 * The Cloudflare ingest Worker never calls it — keep `/node` out of this module.
 */
export function configureSources(config: SourcesConfig = {}): void {
  _config = config
  _sources = null
}

/**
 * Isolate singleton for `@skald-scan/sources`.
 * Worker handlers must use this — do not call createSources() in a route.
 */
export function getSources(): Sources {
  if (!_sources) {
    _sources = createSources(_config)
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
