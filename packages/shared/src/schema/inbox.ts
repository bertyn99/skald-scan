import { sql } from 'drizzle-orm'
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex
} from 'drizzle-orm/sqlite-core'

import {
  AppReportKind,
  AppReportStatus,
  CatalogProposalStatus,
  CatalogReportKind,
  CatalogReportStatus
} from '../constants'
import { users } from './auth'
import { chapters, manga } from './catalog'

const now = () => new Date()

export const catalogProposals = sqliteTable(
  'catalog_proposals',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    note: text('note'),
    matchKey: text('match_key').notNull(),
    status: text('status').notNull().default(CatalogProposalStatus.Pending),
    proposedByUserId: text('proposed_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    supporterCount: integer('supporter_count').notNull().default(1),
    linkedMangaId: text('linked_manga_id')
      .references(() => manga.id, { onDelete: 'set null' }),
    adminNote: text('admin_note'),
    reviewedByUserId: text('reviewed_by_user_id')
      .references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: integer('reviewed_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).$defaultFn(now),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).$defaultFn(now).$onUpdate(now)
  },
  table => [
    index('catalog_proposals_status_created_idx').on(table.status, table.createdAt),
    index('catalog_proposals_proposed_by_idx').on(table.proposedByUserId, table.createdAt),
    uniqueIndex('catalog_proposals_pending_match_key_uniq')
      .on(table.matchKey)
      .where(sql`status = 'pending'`)
  ]
)

export const catalogProposalSupporters = sqliteTable(
  'catalog_proposal_supporters',
  {
    proposalId: text('proposal_id')
      .notNull()
      .references(() => catalogProposals.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).$defaultFn(now)
  },
  table => [
    primaryKey({ columns: [table.proposalId, table.userId] }),
    index('catalog_proposal_supporters_user_idx').on(table.userId)
  ]
)

export const catalogReports = sqliteTable(
  'catalog_reports',
  {
    id: text('id').primaryKey(),
    mangaId: text('manga_id')
      .notNull()
      .references(() => manga.id, { onDelete: 'cascade' }),
    chapterId: text('chapter_id')
      .references(() => chapters.id, { onDelete: 'set null' }),
    kind: text('kind').notNull().default(CatalogReportKind.Other),
    note: text('note'),
    status: text('status').notNull().default(CatalogReportStatus.Pending),
    reportedByUserId: text('reported_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    adminNote: text('admin_note'),
    reviewedByUserId: text('reviewed_by_user_id')
      .references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: integer('reviewed_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).$defaultFn(now),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).$defaultFn(now).$onUpdate(now)
  },
  table => [
    index('catalog_reports_status_created_idx').on(table.status, table.createdAt),
    index('catalog_reports_manga_idx').on(table.mangaId, table.status),
    index('catalog_reports_reported_by_idx').on(table.reportedByUserId, table.createdAt),
    uniqueIndex('catalog_reports_open_chapter_uniq')
      .on(table.reportedByUserId, table.mangaId, table.kind, table.chapterId)
      .where(sql`status = 'pending' AND chapter_id IS NOT NULL`),
    uniqueIndex('catalog_reports_open_manga_kind_uniq')
      .on(table.reportedByUserId, table.mangaId, table.kind)
      .where(sql`status = 'pending' AND chapter_id IS NULL`)
  ]
)

export const appReports = sqliteTable(
  'app_reports',
  {
    id: text('id').primaryKey(),
    kind: text('kind').notNull().default(AppReportKind.Other),
    note: text('note').notNull(),
    pagePath: text('page_path').notNull(),
    userAgent: text('user_agent'),
    viewport: text('viewport'),
    status: text('status').notNull().default(AppReportStatus.Pending),
    reportedByUserId: text('reported_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    adminNote: text('admin_note'),
    reviewedByUserId: text('reviewed_by_user_id')
      .references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: integer('reviewed_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).$defaultFn(now),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).$defaultFn(now).$onUpdate(now)
  },
  table => [
    index('app_reports_status_created_idx').on(table.status, table.createdAt),
    index('app_reports_reported_by_idx').on(table.reportedByUserId, table.createdAt),
    uniqueIndex('app_reports_open_page_kind_uniq')
      .on(table.reportedByUserId, table.kind, table.pagePath)
      .where(sql`status = 'pending'`)
  ]
)
