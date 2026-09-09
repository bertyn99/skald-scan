import { consumeIngestMessage, createRequestLogger } from '@skald-scan/ingest'
import { createError, parseError } from 'evlog'

import type { CloudflareApiClient } from './cloudflare-api.ts'
import { mapLimit } from './map-limit.ts'
import { ackQueueMessages, pullQueueMessages } from './queue.ts'
import { createPullState, type PullLoopState } from './pull-state.ts'
import type { IngestRuntime } from './runtime.ts'

export type { PullLoopState } from './pull-state.ts'
export { createPullState } from './pull-state.ts'

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve()
      return
    }
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      resolve()
    }, { once: true })
  })
}

async function consumePulled(
  runtime: IngestRuntime,
  client: CloudflareApiClient,
  queueId: string,
  deadLetter: boolean,
  state: PullLoopState
): Promise<boolean> {
  const pulled = await pullQueueMessages(client, queueId, {
    batchSize: runtime.config.pullBatchSize,
    visibilityTimeoutMs: runtime.config.visibilityTimeoutMs
  })
  if (pulled.length === 0) {
    return false
  }

  state.messagesPulled += pulled.length
  state.lastBatchSize = pulled.length

  await mapLimit(pulled, runtime.config.pullConcurrency, async (message) => {
    if (!message.body) {
      createRequestLogger({
        method: 'PULL',
        path: '/ingest-pull'
      }).error(createError({
        message: 'Dropped ingest queue payload that is not download-pages or extract-zip',
        status: 400,
        code: 'INVALID_QUEUE_MESSAGE',
        why: 'HTTP pull returned a lease with a body ingest cannot consume'
      }))
      await ackQueueMessages(client, queueId, {
        acks: [{ leaseId: message.leaseId }]
      })
      return
    }

    try {
      await consumeIngestMessage({
        env: runtime.env,
        deadLetter,
        message: {
          attempts: message.attempts,
          body: message.body,
          ack: async () => {
            await ackQueueMessages(client, queueId, {
              acks: [{ leaseId: message.leaseId }]
            })
          },
          retry: async (options) => {
            await ackQueueMessages(client, queueId, {
              retries: [{ leaseId: message.leaseId, delaySeconds: options?.delaySeconds }]
            })
          }
        }
      })
    } finally {
      state.messagesHandled += 1
    }
  })

  return true
}

export type StopPullLoop = () => Promise<void>

export function startPullLoop(
  runtime: IngestRuntime,
  state: PullLoopState
): StopPullLoop {
  const controller = new AbortController()
  const client: CloudflareApiClient = {
    accountId: runtime.config.accountId,
    token: runtime.config.apiToken,
    fetch: runtime.fetch
  }

  state.running = true

  const running = (async () => {
    while (!controller.signal.aborted && !state.shuttingDown) {
      try {
        const hadDownload = await consumePulled(
          runtime,
          client,
          runtime.config.downloadQueueId,
          false,
          state
        )
        if (hadDownload) {
          state.lastPullAt = new Date().toISOString()
          state.lastQueue = 'download'
          state.lastError = null
          continue
        }

        const hadDlq = await consumePulled(
          runtime,
          client,
          runtime.config.downloadDlqId,
          true,
          state
        )
        if (hadDlq) {
          state.lastPullAt = new Date().toISOString()
          state.lastQueue = 'dlq'
          state.lastError = null
          continue
        }

        state.lastQueue = 'idle'
        await sleep(runtime.config.pullIdleMs, controller.signal)
      } catch (error) {
        const wrapped = createError({
          message: parseError(error).message,
          status: 500,
          code: 'INGEST_PULL_FAILED',
          why: 'HTTP pull or ingest consume threw',
          cause: error instanceof Error ? error : undefined
        })
        createRequestLogger({
          method: 'PULL',
          path: '/ingest-pull'
        }).error(wrapped)
        state.lastError = wrapped.message
        await sleep(runtime.config.pullIdleMs, controller.signal)
      }
    }
    state.running = false
  })()

  return async () => {
    state.shuttingDown = true
    controller.abort()
    await running
    state.running = false
  }
}
