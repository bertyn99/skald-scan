import { defineEventHandler } from 'h3'

export default defineEventHandler(async (event) => {
  if (event.path.startsWith('/api/auth')) {
    return
  }

  event.context.authSession = await getRequestSession(event)
})
