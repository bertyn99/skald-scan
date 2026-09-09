import { MangaStatus } from '@skald-scan/shared'
import { defineEventHandler } from 'h3'

import { insertManga } from '../../queries/manga'
import { createMangaBodySchema } from '../../schemas/body'
import { useDrizzle, readValidatedBody, requireAdminRole } from '../../utils/storage'
import { validateCoverUrlForWrite } from '../../utils/cover'

export default defineEventHandler(async (event) => {
  await requireAdminRole(event)

  const body = await readValidatedBody(event, createMangaBodySchema)

  const record = {
    id: crypto.randomUUID(),
    title: body.title,
    description: body.description || null,
    coverUrl: validateCoverUrlForWrite(body.coverUrl),
    status: MangaStatus.Ongoing,
    author: body.author || null,
    artist: body.artist || null,
    tags: body.tags || null
  }

  const db = useDrizzle(event)
  await insertManga(db, record)

  return {
    item: record
  }
})
