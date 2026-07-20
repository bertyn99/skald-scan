export function formatJobError(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error)
  }

  const cause = error.cause
  if (cause instanceof Error) {
    return `${error.message} (${cause.message})`
  }
  if (cause !== undefined) {
    return `${error.message} (${String(cause)})`
  }

  return error.message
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
