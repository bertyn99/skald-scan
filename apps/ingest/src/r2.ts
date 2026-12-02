import { createHash } from 'node:crypto'
import { AwsClient } from 'aws4fetch'
import type { StorageBucketBinding, StorageObject } from '@skald-scan/ingest/storage'

/** S3 DeleteObjects (and Workers R2.delete) accept at most 1000 keys. */
const R2_DELETE_BATCH = 1000

function objectUrl(endpoint: string, bucket: string, key: string): string {
  const encodedKey = key.split('/').map(segment => encodeURIComponent(segment)).join('/')
  return `${endpoint}/${bucket}/${encodedKey}`
}

function xmlEscape(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

function deleteObjectsBody(keys: string[]): string {
  const objects = keys
    .map(key => `<Object><Key>${xmlEscape(key)}</Key></Object>`)
    .join('')
  return `<Delete><Quiet>true</Quiet>${objects}</Delete>`
}

async function toArrayBuffer(
  value: ReadableStream<Uint8Array> | ArrayBuffer | ArrayBufferView | string | Blob
): Promise<ArrayBuffer> {
  if (typeof value === 'string') {
    return new TextEncoder().encode(value).buffer
  }
  if (value instanceof ArrayBuffer) {
    return value
  }
  if (ArrayBuffer.isView(value)) {
    return Uint8Array.from(value as Uint8Array).buffer
  }
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    return value.arrayBuffer()
  }
  return new Response(value).arrayBuffer()
}

export function createR2Binding(input: {
  endpoint: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
}): StorageBucketBinding {
  const client = new AwsClient({
    accessKeyId: input.accessKeyId,
    secretAccessKey: input.secretAccessKey,
    service: 's3',
    region: 'auto'
  })
  const endpoint = input.endpoint.replace(/\/+$/, '')

  async function deleteOne(key: string): Promise<void> {
    const response = await client.fetch(objectUrl(endpoint, input.bucket, key), {
      method: 'DELETE',
      signal: AbortSignal.timeout(30_000)
    })
    await response.body?.cancel().catch(() => {})
    if (response.status !== 404 && !response.ok) {
      throw new Error(`R2 delete ${key} failed: ${response.status}`)
    }
  }

  async function deleteMany(keys: string[]): Promise<void> {
    const body = deleteObjectsBody(keys)
    const md5 = createHash('md5').update(body).digest('base64')
    const response = await client.fetch(`${endpoint}/${input.bucket}?delete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/xml',
        'Content-MD5': md5
      },
      body,
      signal: AbortSignal.timeout(30_000)
    })
    const responseText = await response.text()
    if (!response.ok) {
      throw new Error(
        `R2 delete ${keys.length} keys failed: ${response.status} ${responseText.slice(0, 300)}`
      )
    }
    if (responseText.includes('<Error>')) {
      throw new Error(
        `R2 delete ${keys.length} keys reported partial failure: ${responseText.slice(0, 300)}`
      )
    }
  }

  return {
    async put(key, value, options) {
      const body = await toArrayBuffer(value)
      const headers: Record<string, string> = {}
      if (options?.httpMetadata?.contentType) {
        headers['Content-Type'] = options.httpMetadata.contentType
      }
      if (options?.httpMetadata?.cacheControl) {
        headers['Cache-Control'] = options.httpMetadata.cacheControl
      }
      const response = await client.fetch(objectUrl(endpoint, input.bucket, key), {
        method: 'PUT',
        headers,
        body,
        signal: AbortSignal.timeout(30_000)
      })
      if (!response.ok) {
        throw new Error(`R2 put ${key} failed: ${response.status} ${(await response.text()).slice(0, 300)}`)
      }
      await response.body?.cancel().catch(() => {})
    },
    async get(key): Promise<StorageObject | null> {
      const response = await client.fetch(objectUrl(endpoint, input.bucket, key), {
        method: 'GET',
        signal: AbortSignal.timeout(30_000)
      })
      if (response.status === 404) {
        await response.body?.cancel().catch(() => {})
        return null
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => {})
        throw new Error(`R2 get ${key} failed: ${response.status}`)
      }
      return {
        body: response.body ?? undefined,
        httpEtag: response.headers.get('etag') ?? undefined,
        httpMetadata: {
          contentType: response.headers.get('content-type') ?? undefined,
          cacheControl: response.headers.get('cache-control') ?? undefined
        }
      }
    },
    async delete(key) {
      const keys = Array.isArray(key) ? key : [key]
      if (keys.length === 0) {
        return
      }
      if (keys.length === 1) {
        const only = keys[0]
        if (only === undefined) return
        await deleteOne(only)
        return
      }
      for (let i = 0; i < keys.length; i += R2_DELETE_BATCH) {
        await deleteMany(keys.slice(i, i + R2_DELETE_BATCH))
      }
    }
  }
}
