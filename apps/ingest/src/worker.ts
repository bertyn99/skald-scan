import {
  consumeIngestMessage,
  createRequestLogger,
  type IngestEnv,
  type IngestQueueMessage
} from '@skald-scan/ingest'
import { encodeJsquashPage } from '@skald-scan/ingest/encode-jsquash'

function isDlqQueue(queueName: string): boolean {
  return queueName.endsWith('-dlq')
}

function withEncoder(env: IngestEnv): IngestEnv {
  return {
    ...env,
    encodeIngestedPage: encodeJsquashPage
  }
}

/**
 * Runtime Worker. Must not import `alchemy` — Rolldown would pull Node-only
 * AWS credential providers into the isolate bundle.
 */
export default {
  fetch(
    request: Request,
    _env: IngestEnv,
    ctx: ExecutionContext
  ): Response {
    const log = createRequestLogger({
      method: request.method,
      path: new URL(request.url).pathname,
      waitUntil: ctx.waitUntil.bind(ctx)
    })
    log.emit({ status: 200 })
    return new Response('ok', { status: 200 })
  },

  async queue(
    batch: MessageBatch<IngestQueueMessage>,
    env: IngestEnv,
    ctx: ExecutionContext
  ): Promise<void> {
    const encodedEnv = withEncoder(env)
    const waitUntil = ctx.waitUntil.bind(ctx)
    const deadLetter = isDlqQueue(batch.queue)

    for (const message of batch.messages) {
      await consumeIngestMessage({
        env: encodedEnv,
        deadLetter,
        waitUntil,
        message: {
          attempts: message.attempts ?? 1,
          body: message.body,
          ack: () => {
            message.ack()
          },
          retry: (options) => {
            message.retry(options)
          }
        }
      })
    }
  }
} satisfies ExportedHandler<IngestEnv, IngestQueueMessage>
