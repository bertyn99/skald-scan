type InlineQueueTask = () => Promise<void>

export function createInlineQueuePool(concurrency: number) {
  let active = 0
  const queue: InlineQueueTask[] = []

  async function runTask(task: InlineQueueTask): Promise<void> {
    active++
    try {
      await task()
    } catch (error) {
      console.error(JSON.stringify({
        level: 'error',
        message: 'Inline queue task failed',
        error: error instanceof Error ? error.message : String(error),
        cause: error instanceof Error && error.cause
          ? String(error.cause)
          : undefined
      }))
    } finally {
      active--
      drain()
    }
  }

  function drain(): void {
    while (active < concurrency && queue.length > 0) {
      const task = queue.shift()
      if (!task) {
        return
      }
      void runTask(task)
    }
  }

  function schedule(task: InlineQueueTask): void {
    queue.push(task)
    drain()
  }

  return {
    schedule,
    getActiveCount: () => active,
    getPendingCount: () => queue.length
  }
}
