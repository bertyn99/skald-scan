import { createError, defineEventHandler } from 'h3'

import {
  getStorageFromEvent,
  readEventQuery,
  requireAdminRole
} from '../../utils/storage'

type BrowseQuery = {
  prefix?: string
  cursor?: string
  limit?: number
}

type FolderEntry = {
  name: string
  path: string
}

type FileEntry = {
  key: string
  name: string
  size: number
  uploaded: string
  contentType: string | undefined
}

type BrowseResponse = {
  prefix: string
  folders: FolderEntry[]
  files: FileEntry[]
  truncated: boolean
  cursor: string | null
}

export default defineEventHandler(async (event): Promise<BrowseResponse> => {
  requireAdminRole(event)

  const query = readEventQuery(event) as BrowseQuery
  const prefix = (query.prefix ?? '').trim()
  const cursor = query.cursor?.trim() || undefined
  const limit = Math.min(Math.max(Number(query.limit) || 100, 1), 1000)

  const storage = getStorageFromEvent(event)
  if (!storage.list) {
    throw createError({ statusCode: 500, statusMessage: 'R2 list() is not available in this runtime' })
  }

  const result = await storage.list({
    prefix,
    cursor,
    limit,
    delimiter: '/',
    include: ['httpMetadata']
  })

  const folders: FolderEntry[] = result.delimitedPrefixes
    .map(p => ({
      name: p.slice(prefix.length, -1),
      path: p
    }))
    .filter(f => f.name.length > 0)

  const files: FileEntry[] = result.objects
    .map(obj => ({
      key: obj.key,
      name: obj.key.slice(prefix.length),
      size: obj.size,
      uploaded: obj.uploaded instanceof Date
        ? obj.uploaded.toISOString()
        : new Date(obj.uploaded).toISOString(),
      contentType: obj.httpMetadata?.contentType
    }))
    .filter(f => f.name.length > 0)

  return {
    prefix,
    folders,
    files,
    truncated: result.truncated,
    cursor: result.cursor ?? null
  }
})
