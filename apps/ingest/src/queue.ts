import {
  isIngestQueueMessage,
  type IngestQueueMessage,
  type QueueBinding
} from '@skald-scan/ingest/storage'

import { cfSuccessResult, cloudflareApi, type CloudflareApiClient } from './cloudflare-api.ts'

export type PulledQueueMessage = {
  id: string
  leaseId: string
  attempts: number
  body: IngestQueueMessage | null
}

type PullApiMessage = {
  id?: string
  lease_id?: string
  attempts?: number
  body?: unknown
}

function parseQueueBody(raw: unknown): IngestQueueMessage {
  let body = raw
  if (typeof body === 'string') {
    body = JSON.parse(body) as unknown
  }
  if (!isIngestQueueMessage(body)) {
    throw new Error(`Queue message is not an ingest job: ${JSON.stringify(raw).slice(0, 200)}`)
  }
  return body
}

export async function pullQueueMessages(
  client: CloudflareApiClient,
  queueId: string,
  input: { batchSize: number, visibilityTimeoutMs: number }
): Promise<PulledQueueMessage[]> {
  const payload = await cloudflareApi(client, `/queues/${queueId}/messages/pull`, {
    method: 'POST',
    body: JSON.stringify({
      batch_size: input.batchSize,
      visibility_timeout_ms: input.visibilityTimeoutMs
    })
  })
  const result = cfSuccessResult(payload) as { messages?: PullApiMessage[] } | null
  const messages = result?.messages ?? []
  const pulled: PulledQueueMessage[] = []
  for (const message of messages) {
    if (!message.lease_id) {
      continue
    }
    const base = {
      id: message.id ?? message.lease_id,
      leaseId: message.lease_id,
      attempts: message.attempts ?? 1
    }
    try {
      pulled.push({ ...base, body: parseQueueBody(message.body) })
    } catch {
      pulled.push({ ...base, body: null })
    }
  }
  return pulled
}

export async function ackQueueMessages(
  client: CloudflareApiClient,
  queueId: string,
  input: {
    acks?: Array<{ leaseId: string }>
    retries?: Array<{ leaseId: string, delaySeconds?: number }>
  }
): Promise<void> {
  const acks = input.acks ?? []
  const retries = input.retries ?? []
  if (acks.length === 0 && retries.length === 0) {
    return
  }
  await cloudflareApi(client, `/queues/${queueId}/messages/ack`, {
    method: 'POST',
    body: JSON.stringify({
      acks: acks.map(item => ({ lease_id: item.leaseId })),
      retries: retries.map(item => ({
        lease_id: item.leaseId,
        ...(item.delaySeconds != null ? { delay_seconds: item.delaySeconds } : {})
      }))
    })
  })
}

export function createHttpQueueBinding(
  client: CloudflareApiClient,
  queueId: string
): QueueBinding {
  return {
    async send(message, options) {
      await cloudflareApi(client, `/queues/${queueId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          messages: [{
            content_type: 'json',
            body: message,
            ...(options?.delaySeconds != null && options.delaySeconds > 0
              ? { delay_seconds: options.delaySeconds }
              : {})
          }]
        })
      })
    }
  }
}
