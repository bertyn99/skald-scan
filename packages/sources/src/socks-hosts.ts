/** WeebCentral chapter image CDNs (hotlink-gated; not weebcentral.com itself). */
export const WEEBCENTRAL_PAGE_CDN_HOSTS = [
  'lastation.us',
  'lowee.us',
  'comicknew.pictures'
] as const

/** Apex hosts routed through SOCKS / ingest hop. Suffixes (cdn., www., scans.) match. */
export const DEFAULT_SOCKS_PROXY_HOSTS = [
  'weebcentral.com',
  ...WEEBCENTRAL_PAGE_CDN_HOSTS,
  'flamecomics.xyz'
] as const

export function parseSocksHostList(raw: string | undefined): readonly string[] {
  if (!raw?.trim()) return []
  return raw
    .split(',')
    .map(part => part.trim().toLowerCase())
    .filter(Boolean)
}

/**
 * Defaults plus `SOURCE_SOCKS_PROXY_HOSTS` extras (merged, not replaced).
 */
export function resolveSocksProxyHosts(
  env: Record<string, string | undefined> = {}
): readonly string[] {
  const merged = new Set<string>(DEFAULT_SOCKS_PROXY_HOSTS)
  for (const host of parseSocksHostList(env.SOURCE_SOCKS_PROXY_HOSTS)) {
    merged.add(host)
  }
  return [...merged]
}

export function isSocksEnvConfigured(
  env: Record<string, string | undefined>
): boolean {
  return Boolean(env.SOURCE_SOCKS_PROXY_URL?.trim() || env.SOURCE_SOCKS_PROXY_HOST?.trim())
}

/**
 * True when `hostname` is an exact listed host or a subdomain of one.
 */
export function hostnameUsesSocksProxy(
  hostname: string,
  hostnames: readonly string[]
): boolean {
  const normalized = hostname.toLowerCase()
  return hostnames.some((host) => {
    const listed = host.toLowerCase()
    return normalized === listed || normalized.endsWith(`.${listed}`)
  })
}
