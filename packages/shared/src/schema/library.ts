import { sql } from 'drizzle-orm'
import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex
} from 'drizzle-orm/sqlite-core'

import { CollectionKind } from '../constants'
import { users } from './auth'
import { chapters, manga } from './catalog'

const now = () => new Date()

// Per-user favorites / curated lists of manga.
export const collections = sqliteTable('collections', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  kind: text('kind').notNull().default(CollectionKind.Custom),
  description: text('description'),
  coverUrl: text('cover_url'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).$defaultFn(now),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).$defaultFn(now).$onUpdate(now)
},
  (table) => [
    // Hot path: WHERE user_id = ? (all per-user collection listings).
    index('collections_user_id_idx').on(table.userId),
    uniqueIndex('collections_user_favorites_uniq')
      .on(table.userId)
      .where(sql`kind = 'favorites'`)
  ]
)
export const collectionManga = sqliteTable(
  'collection_manga',
  {
    collectionId: text('collection_id')
      .notNull()
      .references(() => collections.id, { onDelete: 'cascade' }),
    mangaId: text('manga_id')
      .notNull()
      .references(() => manga.id, { onDelete: 'cascade' }),
    addedAt: integer('added_at', { mode: 'timestamp_ms' }).$defaultFn(now)
  },
  (table) => [primaryKey({ columns: [table.collectionId, table.mangaId] }),
    index('collection_manga_manga_added_idx').on(table.mangaId, table.addedAt)
  ]
)

// Per-user reading state. Last-read pointer per chapter + completion flag.
export const readingProgress = sqliteTable(
  'reading_progress',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mangaId: text('manga_id')
      .notNull()
      .references(() => manga.id, { onDelete: 'cascade' }),
    chapterId: text('chapter_id')
      .notNull()
      .references(() => chapters.id, { onDelete: 'cascade' }),
    lastPageRead: integer('last_page_read').default(0),
    read: integer('read', { mode: 'boolean' }).notNull().default(false),
    progressPercent: real('progress_percent').default(0),
    scrollPosition: real('scroll_position'),
    deviceLabel: text('device_label'),
    lastReadAt: integer('last_read_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).$defaultFn(now),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).$defaultFn(now).$onUpdate(now)
  },
  (table) => [
    index('reading_progress_user_manga_idx').on(table.userId, table.mangaId),
    uniqueIndex('reading_progress_user_chapter_idx').on(table.userId, table.chapterId),
    // Bookshelf: WHERE user_id = ? ORDER BY last_read_at DESC.
    index('reading_progress_last_read_idx').on(table.userId, table.lastReadAt)
  ]
)

// Per-user reading preferences. mangaId=null means global default.
// Partial unique indexes handle SQLite NULL semantics (NULL ≠ NULL).
export const readingPreferences = sqliteTable(
  'reading_preferences',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mangaId: text('manga_id')
      .references(() => manga.id, { onDelete: 'cascade' }),
    readingMode: text('reading_mode').notNull(),
    quality: text('quality').notNull(),
    precacheEnabled: integer('precache_enabled', { mode: 'boolean' }).notNull().default(true),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).$defaultFn(now),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).$defaultFn(now).$onUpdate(now)
  },
  (table) => [
    uniqueIndex('reading_prefs_user_manga')
      .on(table.userId, table.mangaId)
      .where(sql`manga_id IS NOT NULL`),
    uniqueIndex('reading_prefs_user_global')
      .on(table.userId)
      .where(sql`manga_id IS NULL`)
  ]
)
