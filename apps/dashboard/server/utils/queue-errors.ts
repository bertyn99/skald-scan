export class QueueRetryAfterError extends Error {
  constructor(
    message: string,
    public readonly delaySeconds: number
  ) {
    super(message)
    this.name = 'QueueRetryAfterError'
  }
}
