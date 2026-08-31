import {
  DEFAULT_HOMEPAGE_SECTIONS,
  homepageSectionItems,
  homepageSections,
  type HomepageSection,
  type HomepageSectionItem
} from '@skald-scan/shared'
import { asc, eq } from 'drizzle-orm'

import type { DrizzleD1Database } from '../utils/drizzle'

export async function listHomepageSections(
  db: DrizzleD1Database
): Promise<HomepageSection[]> {
  const rows = await db.select()
    .from(homepageSections)
    .orderBy(asc(homepageSections.sortOrder), asc(homepageSections.id))
    .all()

  if (rows.length > 0) return rows

  return DEFAULT_HOMEPAGE_SECTIONS.map(section => ({
    id: section.id,
    type: section.type,
    overline: section.overline,
    title: section.title,
    enabled: section.enabled,
    sortOrder: section.sortOrder,
    createdAt: new Date(0),
    updatedAt: new Date(0)
  }))
}

export async function listHomepageSectionItems(
  db: DrizzleD1Database
): Promise<HomepageSectionItem[]> {
  return db.select()
    .from(homepageSectionItems)
    .orderBy(asc(homepageSectionItems.sectionId), asc(homepageSectionItems.sortOrder))
    .all()
}

export async function replaceHomepageLayout(
  db: DrizzleD1Database,
  sections: Array<{
    id: string
    type: string
    overline: string | null
    title: string
    enabled: boolean
    sortOrder: number
    mangaIds: string[]
  }>
): Promise<void> {
  const now = new Date()
  const sectionRows = sections.map(section => ({
    id: section.id,
    type: section.type,
    overline: section.overline,
    title: section.title,
    enabled: section.enabled,
    sortOrder: section.sortOrder,
    createdAt: now,
    updatedAt: now
  }))
  const itemRows = sections.flatMap(section =>
    section.mangaIds.map((mangaId, index) => ({
      sectionId: section.id,
      mangaId,
      sortOrder: index
    }))
  )

  const deleteItems = db.delete(homepageSectionItems)
  const deleteSections = db.delete(homepageSections)
  const insertSections = db.insert(homepageSections).values(sectionRows)

  if (itemRows.length > 0) {
    await db.batch([
      deleteItems,
      deleteSections,
      insertSections,
      db.insert(homepageSectionItems).values(itemRows)
    ])
    return
  }

  await db.batch([deleteItems, deleteSections, insertSections])
}

export async function listHomepageItemsForSection(
  db: DrizzleD1Database,
  sectionId: string
): Promise<HomepageSectionItem[]> {
  return db.select()
    .from(homepageSectionItems)
    .where(eq(homepageSectionItems.sectionId, sectionId))
    .orderBy(asc(homepageSectionItems.sortOrder))
    .all()
}
