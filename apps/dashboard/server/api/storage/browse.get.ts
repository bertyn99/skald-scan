import { createError, defineEventHandler } from 'h3'

import {
  getStorageFromEvent,
  getValidatedQuery,
  requireAdminRole
} from '../../utils/storage'
import { storageBrowseQuerySchema } from '../../schemas/query'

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
  await requireAdminRole(event)

  const query = await getValidatedQuery(event, storageBrowseQuerySchema)
  const prefix = query.prefix ?? ''
  const cursor = query.cursor
  const limit = query.limit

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
