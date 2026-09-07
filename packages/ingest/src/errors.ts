import * as Data from 'effect/Data'
import * as Effect from 'effect/Effect'

export class QueueRetryAfter extends Data.TaggedError('QueueRetryAfter')<{
  delaySeconds: number
  message: string
}> {}

export class SlotSkip extends Data.TaggedError('SlotSkip')<{
  reason: string
}> {}

export class DecodeLimit extends Data.TaggedError('DecodeLimit')<{
  message: string
}> {}

export class JobClaimStale extends Data.TaggedError('JobClaimStale')<{}> {}

export class SourceRateLimit extends Data.TaggedError('SourceRateLimit')<{
  delaySeconds: number
}> {}

export function mapUnknownError(error: unknown): Effect.Effect<never, never> {
  if (error instanceof Error && error.name === 'QueueRetryAfterError') {
    const delay = (error as { delaySeconds?: number }).delaySeconds ?? 30
    return Effect.die(new QueueRetryAfter({ delaySeconds: delay, message: error.message }))
  }
  return Effect.die(error)
}
