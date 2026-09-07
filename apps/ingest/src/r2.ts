import { AwsClient } from 'aws4fetch'
import type { StorageBucketBinding, StorageObject } from '@skald-scan/ingest/storage'

function objectUrl(endpoint: string, bucket: string, key: string): string {
  const encodedKey = key.split('/').map(segment => encodeURIComponent(segment)).join('/')
  return `${endpoint}/${bucket}/${encodedKey}`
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
        body
      })
      if (!response.ok) {
        throw new Error(`R2 put ${key} failed: ${response.status} ${(await response.text()).slice(0, 300)}`)
      }
    },
    async get(key): Promise<StorageObject | null> {
      const response = await client.fetch(objectUrl(endpoint, input.bucket, key), {
        method: 'GET'
      })
      if (response.status === 404) {
        return null
      }
      if (!response.ok) {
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
      const response = await client.fetch(objectUrl(endpoint, input.bucket, key), {
        method: 'DELETE'
      })
      if (response.status !== 404 && !response.ok) {
        throw new Error(`R2 delete ${key} failed: ${response.status}`)
      }
    }
  }
}
