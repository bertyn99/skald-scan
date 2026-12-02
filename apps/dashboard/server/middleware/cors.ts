import { defineEventHandler, getRequestHeader, setResponseHeaders } from 'h3'

export default defineEventHandler((event) => {
  const readerUrl = process.env.READER_URL ?? 'http://localhost:3001'
  const origin = getRequestHeader(event, 'origin')
  const isAllowedOrigin = origin === readerUrl || (import.meta.dev && Boolean(origin?.startsWith('http://localhost:')))

  if (origin && isAllowedOrigin) {
    setResponseHeaders(event, {
      'Access-Control-Allow-Origin': origin,
      'Vary': 'Origin',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Credentials': 'true'
    })
  }

  if (event.method === 'OPTIONS') {
    event.node.res.statusCode = 204
    return ''
  }
})
