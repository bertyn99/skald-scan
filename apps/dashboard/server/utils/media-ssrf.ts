/**
 * SSRF allowlist for outbound cover / page fetches.
 * Referer and User-Agent adapters stay on the sources `assetHeaders` seam.
 */

function parseIPv4ToUint32(host: string): number | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (!match) {
    return null
  }

  const a = Number(match[1])
  const b = Number(match[2])
  const c = Number(match[3])
  const d = Number(match[4])

  if (a > 255 || b > 255 || c > 255 || d > 255) {
    return null
  }

  return ((a << 24) | (b << 16) | (c << 8) | d) >>> 0
}

function parseIPv6ToBigInt(rawAddr: string): bigint | null {
  let addr = rawAddr
  if (addr.startsWith('[') && addr.endsWith(']')) {
    addr = addr.slice(1, -1)
  }

  const lastColon = addr.lastIndexOf(':')
  if (lastColon !== -1 && addr.indexOf('.') > lastColon) {
    const ipv4Str = addr.slice(lastColon + 1)
    const ipv4 = parseIPv4ToUint32(ipv4Str)
    if (ipv4 === null) {
      return null
    }
    const hexHigh = ((ipv4 >>> 16) & 0xFFFF).toString(16)
    const hexLow = (ipv4 & 0xFFFF).toString(16)
    addr = addr.slice(0, lastColon + 1) + hexHigh + ':' + hexLow
  }

  const halves = addr.split('::')
  if (halves.length > 2) {
    return null
  }

  if (halves.length === 2) {
    const left = halves[0] ? halves[0].split(':') : []
    const right = halves[1] ? halves[1].split(':') : []
    const missing = 8 - left.length - right.length
    if (missing < 0) {
      return null
    }
    const middle = Array.from({ length: missing }, () => '0')
    return ipv6GroupsToBigInt([...left, ...middle, ...right])
  }

  const groups = addr.split(':')
  if (groups.length !== 8) {
    return null
  }
  return ipv6GroupsToBigInt(groups)
}

function ipv6GroupsToBigInt(groups: string[]): bigint | null {
  let result = 0n
  for (const g of groups) {
    const num = Number.parseInt(g, 16)
    if (!Number.isFinite(num) || num < 0 || num > 0xFFFF) {
      return null
    }
    result = (result << 16n) | BigInt(num)
  }
  return result
}

const BLOCKED_IPV4_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x00000000, 0x00FFFFFF],
  [0x0A000000, 0x0AFFFFFF],
  [0x64400000, 0x647FFFFF],
  [0x7F000000, 0x7FFFFFFF],
  [0xA9FE0000, 0xA9FEFFFF],
  [0xAC100000, 0xAC1FFFFF],
  [0xC0000000, 0xC00000FF],
  [0xC0000200, 0xC00002FF],
  [0xC0A80000, 0xC0A8FFFF],
  [0xC6120000, 0xC613FFFF],
  [0xC6336400, 0xC63364FF],
  [0xCB007100, 0xCB0071FF],
  [0xE0000000, 0xFFFFFFFF]
]

const BLOCKED_IPV6_RANGES: ReadonlyArray<readonly [bigint, bigint]> = [
  [0n, 0xFFFFFFFFn],
  [0x00000000000000000000FFFF00000000n, 0x00000000000000000000FFFFFFFFFFFFn],
  [0x0064FF9B000000000000000000000000n, 0x0064FF9B00000000000000000000FFFFFFFFn],
  [0xFC000000000000000000000000000000n, 0xFDFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFn],
  [0xFE800000000000000000000000000000n, 0xFEBFFFFFFFFFFFFFFFFFFFFFFFFFFFFFn]
]

function isBlockedIpv4(ip: number): boolean {
  for (const [start, end] of BLOCKED_IPV4_RANGES) {
    if (ip >= start && ip <= end) {
      return true
    }
  }
  return false
}

function isBlockedIpv6(ip: bigint): boolean {
  for (const [start, end] of BLOCKED_IPV6_RANGES) {
    if (ip >= start && ip <= end) {
      return true
    }
  }
  return false
}

export const isExternalHttpUrl = (url: string): boolean =>
  url.startsWith('http://') || url.startsWith('https://')

export function normalizeExternalMediaUrl(url: string): string | null {
  const trimmed = url.trim()
  if (!trimmed) {
    return null
  }

  const firstToken = trimmed.split(/\s+/)[0] ?? ''
  if (!firstToken) {
    return null
  }

  if (firstToken.startsWith('//')) {
    return `https:${firstToken}`
  }

  if (isExternalHttpUrl(firstToken)) {
    return firstToken
  }

  return null
}

export function isAllowedExternalMediaUrl(url: string): boolean {
  const normalized = normalizeExternalMediaUrl(url)
  if (!normalized) {
    return false
  }

  try {
    const parsed = new URL(normalized)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false
    }

    const host = parsed.hostname.toLowerCase().replace(/\.+$/, '')

    if (host.endsWith('.local') || host.endsWith('.internal')) {
      return false
    }

    if (host === 'localhost' || host.endsWith('.localhost')) {
      return false
    }

    if (host === 'metadata.google.internal' || host === 'metadata.azure.com') {
      return false
    }
    if (host.startsWith('metadata.') || host.endsWith('.metadata')) {
      return false
    }

    if (host.endsWith('.r2.dev') || host.endsWith('.cloudflarestorage.com')) {
      return false
    }

    const ipv4 = parseIPv4ToUint32(host)
    if (ipv4 !== null) {
      return !isBlockedIpv4(ipv4)
    }

    if (host.includes(':')) {
      const ipv6 = parseIPv6ToBigInt(host)
      if (ipv6 !== null) {
        return !isBlockedIpv6(ipv6)
      }
    }

    return true
  } catch {
    return false
  }
}

export const isExternalCoverUrl = isExternalHttpUrl
export const normalizeExternalCoverUrl = normalizeExternalMediaUrl
export const isAllowedExternalCoverUrl = isAllowedExternalMediaUrl
