import { createError, defineEventHandler } from 'h3'

import {
  getMangaEditRow,
  updateMangaCatalogFields,
  type MangaCatalogPatch
} from '../../queries/manga'
import {
  useDrizzle,
  readEventBody,
  readEventParam,
  requireAdminRole
} from '../../utils/storage'
import { validateCoverUrlForWrite } from '../../utils/cover'

type UpdateMangaBody = {
  title?: string
  description?: string | null
  coverUrl?: string | null
  author?: string | null
  artist?: string | null
  tags?: string | null
  status?: string
}

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  if (!mangaId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId is required' })
  }

  const body = await readEventBody<UpdateMangaBody>(event)

  const patch: MangaCatalogPatch = {}
  if (body.title !== undefined) patch.title = body.title.trim()
  if (body.description !== undefined) patch.description = normalizeNullableText(body.description)
  if (body.coverUrl !== undefined) patch.coverUrl = validateCoverUrlForWrite(body.coverUrl)
  if (body.author !== undefined) patch.author = normalizeNullableText(body.author)
  if (body.artist !== undefined) patch.artist = normalizeNullableText(body.artist)
  if (body.tags !== undefined) patch.tags = normalizeNullableText(body.tags)
  if (body.status !== undefined) patch.status = body.status.trim()

  if (Object.keys(patch).length === 0) {
    throw createError({ statusCode: 400, statusMessage: 'No fields to update' })
  }

  const db = useDrizzle(event)
  await updateMangaCatalogFields(db, mangaId, patch)

  const item = await getMangaEditRow(db, mangaId)

  if (!item) {
    throw createError({ statusCode: 404, statusMessage: 'Manga not found' })
  }

  return { item }
})

const normalizeNullableText = (value: string | null): string | null => {
  if (value === null) {
    return null
  }

  const normalized = value.trim()

  return normalized.length > 0 ? normalized : null
}
