/**
 * Serialize work per Chapter so two Jobs for the same slot do not encode twice.
 * In-flight only — completed work is not cached.
 */
export function createChapterGate() {
  const tail = new Map<string, Promise<void>>()

  return async function runExclusive(
    chapterId: string,
    work: () => Promise<void>
  ): Promise<void> {
    const previous = tail.get(chapterId) ?? Promise.resolve()
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    const queued = previous.then(() => held)
    tail.set(chapterId, queued)
    await previous
    try {
      await work()
    } finally {
      release()
      if (tail.get(chapterId) === queued) {
        tail.delete(chapterId)
      }
    }
  }
}
