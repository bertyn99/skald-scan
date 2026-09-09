export function toFetchUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href
  return input.url
}

export function mergeRequestInit(input: RequestInfo | URL, init?: RequestInit): RequestInit {
  const merged: RequestInit = { ...init }
  if (input instanceof Request) {
    if (!merged.method) merged.method = input.method
    if (!merged.headers) merged.headers = input.headers
    if (!merged.signal) merged.signal = input.signal
    if (!merged.redirect) merged.redirect = input.redirect
    if (merged.body === undefined && input.body) merged.body = input.body
  }
  return merged
}

export function headersToRecord(headers?: HeadersInit): Record<string, string> {
  if (!headers) return {}
  if (headers instanceof Headers) {
    const out: Record<string, string> = {}
    headers.forEach((value, key) => {
      out[key] = value
    })
    return out
  }
  if (Array.isArray(headers)) {
    const out: Record<string, string> = {}
    for (const [key, value] of headers) {
      out[key] = value
    }
    return out
  }
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(headers)) {
    if (typeof value === 'string') out[key] = value
  }
  return out
}
