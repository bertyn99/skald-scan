export async function mapLimit<T>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T) => Promise<void>
): Promise<void> {
  if (items.length === 0) {
    return
  }
  const limit = Math.max(1, Math.min(concurrency, items.length))
  let next = 0
  const workers = Array.from({ length: limit }, async () => {
    while (next < items.length) {
      const index = next
      next += 1
      const item = items[index]
      if (item === undefined) {
        break
      }
      await fn(item)
    }
  })
  await Promise.all(workers)
}
