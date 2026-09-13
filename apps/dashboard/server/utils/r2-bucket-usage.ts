export type R2BucketUsage = {
  payloadBytes: number
  metadataBytes: number
  objectCount: number
  updatedAt: string | null
}

type R2UsageApiResult = {
  end?: string
  payloadSize?: string | number
  metadataSize?: string | number
  objectCount?: string | number
}

export type R2UsageLookup = {
  accountId: string
  apiToken: string
  bucketName: string
  fetch?: typeof fetch
}

function parseUsageNumber(value: string | number | undefined): number {
  if (value == null) {
    return 0
  }
  const parsed = typeof value === 'number' ? value : Number.parseInt(value, 10)
  return Number.isFinite(parsed) ? parsed : 0
}

export async function fetchR2BucketUsage(
  lookup: R2UsageLookup
): Promise<R2BucketUsage | null> {
  const accountId = lookup.accountId.trim()
  const apiToken = lookup.apiToken.trim()
  const bucketName = lookup.bucketName.trim()

  if (!accountId || !apiToken || !bucketName) {
    return null
  }

  const fetchImpl = lookup.fetch ?? fetch
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/r2/buckets/${bucketName}/usage`
  const response = await fetchImpl(url, {
    headers: {
      Authorization: `Bearer ${apiToken}`
    }
  })

  if (!response.ok) {
    return null
  }

  const body = await response.json() as {
    success?: boolean
    result?: R2UsageApiResult
  }

  if (body.success !== true || !body.result) {
    return null
  }

  const result = body.result
  return {
    payloadBytes: parseUsageNumber(result.payloadSize),
    metadataBytes: parseUsageNumber(result.metadataSize),
    objectCount: parseUsageNumber(result.objectCount),
    updatedAt: typeof result.end === 'string' ? result.end : null
  }
}
