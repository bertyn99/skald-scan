type CloudflareListResponse = {
  success?: boolean
  result?: {
    consumers?: Array<{ type?: string, consumer_id?: string }>
  }
  errors?: Array<{ message?: string }>
}

async function cfJson(
  accountId: string,
  token: string,
  path: string,
  init: RequestInit = {}
): Promise<CloudflareListResponse> {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...init.headers
    }
  })
  const body = await response.json() as CloudflareListResponse
  if (!response.ok || body.success === false) {
    const detail = body.errors?.[0]?.message ?? `HTTP ${response.status}`
    throw new Error(`Cloudflare ${path}: ${detail}`)
  }
  return body
}

async function ensureHttpPullConsumer(input: {
  accountId: string
  token: string
  queueId: string
  batchSize: number
  maxRetries: number
  visibilityTimeoutMs: number
}): Promise<void> {
  const current = await cfJson(input.accountId, input.token, `/queues/${input.queueId}`)
  const hasPull = current.result?.consumers?.some(consumer => consumer.type === 'http_pull')
  if (hasPull) {
    return
  }

  await cfJson(input.accountId, input.token, `/queues/${input.queueId}/consumers`, {
    method: 'POST',
    body: JSON.stringify({
      type: 'http_pull',
      settings: {
        batch_size: input.batchSize,
        max_retries: input.maxRetries,
        visibility_timeout_ms: input.visibilityTimeoutMs
      }
    })
  })
}

/**
 * Prod Coolify ingest pulls these queues over HTTP. Skip when credentials
 * are missing (local profile deploy / alchemy dev).
 */
export async function ensureDownloadQueueHttpPull(input: {
  accountId?: string
  apiToken?: string
  downloadQueueId: string
  downloadDlqId: string
}): Promise<void> {
  const accountId = input.accountId?.trim()
  const token = input.apiToken?.trim()
  if (!accountId || !token) {
    return
  }

  await ensureHttpPullConsumer({
    accountId,
    token,
    queueId: input.downloadQueueId,
    batchSize: 3,
    maxRetries: 3,
    visibilityTimeoutMs: 15 * 60 * 1000
  })
  await ensureHttpPullConsumer({
    accountId,
    token,
    queueId: input.downloadDlqId,
    batchSize: 10,
    maxRetries: 0,
    visibilityTimeoutMs: 5 * 60 * 1000
  })
}
