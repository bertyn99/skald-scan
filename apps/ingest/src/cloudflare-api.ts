export class CloudflareApiError extends Error {
  readonly status: number
  readonly path: string

  constructor(status: number, path: string, detail: string) {
    super(`Cloudflare API ${status} ${path}: ${detail}`)
    this.name = 'CloudflareApiError'
    this.status = status
    this.path = path
  }
}

export type CloudflareApiClient = {
  accountId: string
  token: string
  fetch: typeof fetch
}

export async function cloudflareApi(
  client: CloudflareApiClient,
  path: string,
  init: RequestInit = {}
): Promise<unknown> {
  const url = path.startsWith('https://')
    ? path
    : `https://api.cloudflare.com/client/v4/accounts/${client.accountId}${path}`
  const headers = new Headers(init.headers)
  headers.set('Authorization', `Bearer ${client.token}`)
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const response = await client.fetch(url, {
    signal: init.signal ?? AbortSignal.timeout(30_000),
    ...init,
    headers
  })
  const text = await response.text()
  let parsed: unknown = null
  if (text) {
    try {
      parsed = JSON.parse(text) as unknown
    } catch {
      parsed = text
    }
  }

  if (!response.ok) {
    const detail = typeof parsed === 'string'
      ? parsed.slice(0, 500)
      : JSON.stringify(parsed).slice(0, 500)
    throw new CloudflareApiError(response.status, path, detail)
  }

  return parsed
}

export function cfSuccessResult(payload: unknown): unknown {
  if (payload == null || typeof payload !== 'object') {
    return payload
  }
  const body = payload as { success?: boolean, result?: unknown, errors?: Array<{ message?: string }> }
  if (body.success === false) {
    const message = body.errors?.[0]?.message ?? 'Cloudflare API success=false'
    throw new Error(message)
  }
  return body.result
}
