/**
 * Allow only same-origin relative paths (block open redirects like //evil or https://…).
 */
export function safeInternalPath(candidate: unknown, fallback: string): string {
  if (typeof candidate !== 'string') return fallback
  const path = candidate.trim()
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('://')) {
    return fallback
  }
  return path
}
