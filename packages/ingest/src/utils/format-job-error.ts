function headline(error: Error): string {
  if (error.name && error.name !== 'Error') {
    return `${error.name}: ${error.message}`
  }
  return error.message
}

function firstUsefulStackFrame(stack: string | undefined): string | undefined {
  if (!stack) {
    return undefined
  }
  const line = stack
    .split('\n')
    .map(entry => entry.trim())
    .find(entry => entry.startsWith('at '))
  return line?.replace(/^at\s+/, '')
}

export function formatJobError(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error)
  }

  let text = headline(error)

  const cause = error.cause
  if (cause instanceof Error) {
    text += ` (${headline(cause)})`
  } else if (cause !== undefined) {
    text += ` (${String(cause)})`
  }

  const frame = firstUsefulStackFrame(error.stack)
  if (frame) {
    text += ` at ${frame}`
  }

  return text
}

export function parseJobErrorFromMetadata(metadata: string | null): string | undefined {
  if (!metadata) {
    return undefined
  }

  try {
    const parsed = JSON.parse(metadata) as Record<string, unknown>
    if (typeof parsed.error === 'string' && parsed.error.length > 0) {
      return parsed.error
    }
  } catch (error) {
    // metadata parsing should never throw — but if it does (corrupt JSON),
    // fall back to the raw string so the admin UI still shows something.
    void error
    return metadata
  }

  return metadata
}
