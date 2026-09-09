import { createError, defineEventHandler } from 'h3'

import {
  getMangaEditRow,
  updateMangaCatalogFields,
  type MangaCatalogPatch
} from '../../queries/manga'
import {
  useDrizzle,
  readValidatedBody,
  requireEventParam,
  requireAdminRole
} from '../../utils/storage'
import { validateCoverUrlForWrite } from '../../utils/cover'
import { updateMangaBodySchema } from '../../schemas/body'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const mangaId = requireEventParam(event, 'mangaId')
  const body = await readValidatedBody(event, updateMangaBodySchema)

  const patch: MangaCatalogPatch = {}
  if (body.title !== undefined) patch.title = body.title
  if (body.description !== undefined) patch.description = normalizeNullableText(body.description)
  if (body.coverUrl !== undefined) patch.coverUrl = validateCoverUrlForWrite(body.coverUrl)
  if (body.author !== undefined) patch.author = normalizeNullableText(body.author)
  if (body.artist !== undefined) patch.artist = normalizeNullableText(body.artist)
  if (body.tags !== undefined) patch.tags = normalizeNullableText(body.tags)
  if (body.status !== undefined) patch.status = body.status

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
