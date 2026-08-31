import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'

import { manga } from './catalog'

const now = () => new Date()

export const homepageSections = sqliteTable(
  'homepage_sections',
  {
    id: text('id').primaryKey(),
    type: text('type').notNull(),
    overline: text('overline'),
    title: text('title').notNull(),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
    sortOrder: integer('sort_order').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).$defaultFn(now),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).$defaultFn(now).$onUpdate(now)
  },
  table => [
    index('homepage_sections_sort_idx').on(table.sortOrder)
  ]
)

export const homepageSectionItems = sqliteTable(
  'homepage_section_items',
  {
    sectionId: text('section_id')
      .notNull()
      .references(() => homepageSections.id, { onDelete: 'cascade' }),
    mangaId: text('manga_id')
      .notNull()
      .references(() => manga.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull()
  },
  table => [
    primaryKey({ columns: [table.sectionId, table.mangaId] }),
    index('homepage_section_items_section_sort_idx').on(table.sectionId, table.sortOrder)
  ]
)
