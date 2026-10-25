/**
 * Bounded prefetch over an async iterable. Starts the next `concurrency`
 * tasks before the previous result is consumed, then yields in source order.
 * Backpressure: at most `concurrency` in-flight promises (object-mode HWM).
 */
export async function* prefetchMap<T, U>(
  source: AsyncIterable<T> | Iterable<T>,
  fn: (item: T) => Promise<U>,
  concurrency: number
): AsyncGenerator<U> {
  if (concurrency < 1) {
    throw new Error('prefetch concurrency must be >= 1')
  }

  const iterator = iterate(source)
  const inFlight: Array<Promise<U>> = []

  const enqueue = async (): Promise<boolean> => {
    const next = await iterator.next()
    if (next.done) {
      return false
    }
    const task = fn(next.value)
    // A later page can reject while we are throwing on an earlier one.
    // Attach a handler now so Node does not treat that as unhandledRejection
    // (two of those abort Coolify ingest: "second error, exiting").
    void task.then(() => undefined, () => undefined)
    inFlight.push(task)
    return true
  }

  try {
    while (inFlight.length < concurrency) {
      if (!(await enqueue())) {
        break
      }
    }

    while (inFlight.length > 0) {
      const current = inFlight.shift()
      if (!current) {
        break
      }
      const value = await current
      await enqueue()
      yield value
    }
  } finally {
    await Promise.allSettled(inFlight)
  }
}

async function* iterate<T>(
  source: AsyncIterable<T> | Iterable<T>
): AsyncGenerator<T> {
  if (isAsyncIterable(source)) {
    for await (const item of source) {
      yield item
    }
    return
  }
  for (const item of source) {
    yield item
  }
}

function isAsyncIterable<T>(
  source: AsyncIterable<T> | Iterable<T>
): source is AsyncIterable<T> {
  return typeof (source as AsyncIterable<T>)[Symbol.asyncIterator] === 'function'
}
