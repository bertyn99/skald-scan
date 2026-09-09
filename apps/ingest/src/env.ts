import { SOURCE_DOWNLOAD_IN_FLIGHT } from '@skald-scan/ingest'

/** Align HTTP pull with per-Source download wave cap (see `SOURCE_DOWNLOAD_IN_FLIGHT`). */
export const DEFAULT_INGEST_PULL_PARALLELISM = SOURCE_DOWNLOAD_IN_FLIGHT

export type IngestRuntimeEnv = {
  port: number
  accountId: string
  apiToken: string
  downloadQueueId: string
  downloadDlqId: string
  d1DatabaseId: string
  kvNamespaceId: string
  r2AccountId: string
  r2AccessKeyId: string
  r2SecretAccessKey: string
  r2Bucket: string
  r2Endpoint: string
  betterAuthUrl: string
  pullIdleMs: number
  pullBatchSize: number
  pullConcurrency: number
  visibilityTimeoutMs: number
}

function required(env: Record<string, string | undefined>, key: string): string {
  const value = env[key]?.trim()
  if (!value) {
    throw new Error(`Missing required env ${key}`)
  }
  return value
}

function optionalNumber(
  env: Record<string, string | undefined>,
  key: string,
  fallback: number
): number {
  const raw = env[key]?.trim()
  if (!raw) {
    return fallback
  }
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid numeric env ${key}`)
  }
  return parsed
}

export function parseIngestRuntimeEnv(
  env: Record<string, string | undefined> = process.env
): IngestRuntimeEnv {
  const accountId = required(env, 'CF_ACCOUNT_ID')
  const r2AccountId = env.R2_ACCOUNT_ID?.trim() || accountId
  const r2Endpoint = env.R2_ENDPOINT?.trim()
    || `https://${r2AccountId}.r2.cloudflarestorage.com`

  const pullBatchSize = optionalNumber(
    env,
    'INGEST_PULL_BATCH_SIZE',
    DEFAULT_INGEST_PULL_PARALLELISM
  )
  const pullConcurrency = env.INGEST_PULL_CONCURRENCY?.trim()
    ? optionalNumber(env, 'INGEST_PULL_CONCURRENCY', pullBatchSize)
    : pullBatchSize

  return {
    port: optionalNumber(env, 'PORT', 3000),
    accountId,
    apiToken: required(env, 'CF_API_TOKEN'),
    downloadQueueId: required(env, 'CF_DOWNLOAD_QUEUE_ID'),
    downloadDlqId: required(env, 'CF_DOWNLOAD_DLQ_ID'),
    d1DatabaseId: required(env, 'CF_D1_DATABASE_ID'),
    kvNamespaceId: required(env, 'CF_KV_NAMESPACE_ID'),
    r2AccountId,
    r2AccessKeyId: required(env, 'R2_ACCESS_KEY_ID'),
    r2SecretAccessKey: required(env, 'R2_SECRET_ACCESS_KEY'),
    r2Bucket: required(env, 'R2_BUCKET'),
    r2Endpoint: r2Endpoint.replace(/\/+$/, ''),
    betterAuthUrl: env.BETTER_AUTH_URL?.trim() || 'http://localhost:3000',
    pullIdleMs: optionalNumber(env, 'INGEST_PULL_IDLE_MS', 500),
    pullBatchSize,
    pullConcurrency,
    visibilityTimeoutMs: optionalNumber(env, 'INGEST_VISIBILITY_TIMEOUT_MS', 15 * 60 * 1000)
  }
}
