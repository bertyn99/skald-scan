import { createError, defineEventHandler } from 'h3'

import { updateChapterInManga, type ChapterFieldPatch } from '../../../../queries/chapters'
import {
  useDrizzle,
  readEventBody,
  readEventParam,
  requireAdminRole
} from '../../../../utils/storage'

type UpdateChapterBody = {
  title?: string
  chapterNumber?: number
}

export default defineEventHandler(async (event) => {
  requireAdminRole(event)

  const mangaId = readEventParam(event, 'mangaId')
  const chapterId = readEventParam(event, 'chapterId')
  if (!mangaId || !chapterId) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId and chapterId are required' })
  }

  const body = await readEventBody<UpdateChapterBody>(event)
  const db = useDrizzle(event)

  const updates: ChapterFieldPatch = {}
  if (body.title !== undefined) updates.title = body.title?.trim() || null
  if (typeof body.chapterNumber === 'number') updates.chapterNumber = body.chapterNumber

  await updateChapterInManga(db, mangaId, chapterId, updates)

  return { updated: true }
})
