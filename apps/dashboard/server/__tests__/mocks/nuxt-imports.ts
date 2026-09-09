import { createError, type H3Event } from 'h3'

type SessionUser = {
  id?: string
  role?: string
  disabled?: boolean | null
}

type SessionValue = {
  session?: { id?: string } | null
  user?: SessionUser | null
} | null

function readInjectedSession(event: H3Event): SessionValue {
  return event.context.authSession ?? null
}

export async function getRequestSession(event: H3Event): Promise<SessionValue> {
  return readInjectedSession(event)
}

export async function getUserSession(event: H3Event): Promise<SessionValue> {
  return readInjectedSession(event)
}

export async function refreshSessionCookieCache(_event: H3Event): Promise<void> {}

export async function requireUserSession(
  event: H3Event,
  options?: { user?: { role?: string | string[] } }
) {
  const session = readInjectedSession(event)
  if (!session?.session) {
    throw createError({ statusCode: 401, statusMessage: 'Authentication required' })
  }

  if (options?.user?.role) {
    const allowed = Array.isArray(options.user.role) ? options.user.role : [options.user.role]
    if (!allowed.includes(session.user?.role ?? '')) {
      throw createError({ statusCode: 403, statusMessage: 'Access denied' })
    }
  }

  return session
}
