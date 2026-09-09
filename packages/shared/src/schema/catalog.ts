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

import { ChapterStatus, Language, MangaStatus, SourceId, SyncStatus } from '../constants'
import { users } from './auth'

const now = () => new Date()

export const manga = sqliteTable(
  'manga',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    description: text('description'),
    coverUrl: text('cover_url'),
    status: text('status').notNull().default(MangaStatus.Ongoing),
    mangaDexId: text('manga_dex_id').unique(),
    author: text('author'),
    artist: text('artist'),
    tags: text('tags'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).$defaultFn(now),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).$defaultFn(now).$onUpdate(now),
    uploadedBy: text('uploaded_by'),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
    // Multi-source: canonical cross-source identity (denormalized from primary mangaSources row).
    canonicalOriginalTitle: text('canonical_original_title'),
    canonicalOriginalLang: text('canonical_original_lang'), // 'ja' | 'ko' | 'zh' | null
    canonicalMatchKey: text('canonical_match_key'), // normalized title for exact-match joins
    // Publish/hide state. Visible=true -> reader can see it.
    published: integer('published', { mode: 'boolean' }).notNull().default(true),
    // Merge tracking. When non-null, this manga was merged INTO the referenced mangaId.
    mergedIntoId: text('merged_into_id'),
    // Popularity / engagement counters (recounted on mutation, never ±1).
    likeCount: integer('like_count').notNull().default(0),
    libraryCount: integer('library_count').notNull().default(0),
    likeLibraryOverlapCount: integer('like_library_overlap_count').notNull().default(0),
    // Hybrid popularity: seed (first-write-wins) + organic engagement.
    sourceSeedScore: real('source_seed_score').notNull().default(0),
    sourceSeedOverride: real('source_seed_override'),
    sourceSeedSetAt: integer('source_seed_set_at', { mode: 'timestamp_ms' }),
    popularityScore: real('popularity_score').notNull().default(0),
    trendingScore: real('trending_score').notNull().default(0),
    scoresUpdatedAt: integer('scores_updated_at', { mode: 'timestamp_ms' }),
    popularityHidden: integer('popularity_hidden', { mode: 'boolean' }).notNull().default(false),
    popularityBoostUntil: integer('popularity_boost_until', { mode: 'timestamp_ms' }),
    popularityBoostFactor: real('popularity_boost_factor').notNull().default(1),
    // Format metadata (orthogonal to categories).
    originFormat: text('origin_format'),
    isWebtoon: integer('is_webtoon', { mode: 'boolean' }).notNull().default(false),
    contentRating: text('content_rating').notNull().default('general')
  },
  (table) => [
    index('manga_status_idx').on(table.status),
    index('manga_updated_at_idx').on(table.updatedAt),
    index('manga_title_idx').on(table.title),
    index('manga_match_key_idx').on(table.canonicalMatchKey),
    index('manga_published_idx').on(table.published),
    index('manga_merged_into_idx').on(table.mergedIntoId),
    index('manga_popularity_idx').on(table.published, table.popularityHidden, table.popularityScore),
    index('manga_trending_idx').on(table.published, table.popularityHidden, table.trendingScore),
    index('manga_content_rating_idx').on(table.contentRating),
    index('manga_boost_until_idx').on(table.popularityBoostUntil)
  ]
)

export const mangaLikes = sqliteTable(
  'manga_likes',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mangaId: text('manga_id')
      .notNull()
      .references(() => manga.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).$defaultFn(now)
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.mangaId] }),
    index('manga_likes_manga_created_idx').on(table.mangaId, table.createdAt),
    index('manga_likes_user_idx').on(table.userId)
  ]
)

export const mangaCategories = sqliteTable(
  'manga_categories',
  {
    mangaId: text('manga_id')
      .notNull()
      .references(() => manga.id, { onDelete: 'cascade' }),
    facet: text('facet').notNull(),
    category: text('category').notNull()
  },
  (table) => [
    primaryKey({ columns: [table.mangaId, table.facet, table.category] }),
    index('manga_categories_facet_category_idx').on(table.facet, table.category, table.mangaId)
  ]
)

export const chapters = sqliteTable(
  'chapters',
  {
    id: text('id').primaryKey(),
    mangaId: text('manga_id')
      .notNull()
      .references(() => manga.id, { onDelete: 'cascade' }),
    title: text('title'),
    chapterNumber: real('chapter_number').notNull(),
    language: text('language').default(Language.En),
    pagesCount: integer('pages_count').default(0),
    status: text('status').default(ChapterStatus.Available),
    scanlator: text('scanlator'),
    mangaDexChapterId: text('manga_dex_chapter_id').unique(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).$defaultFn(now),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).$defaultFn(now).$onUpdate(now),
    // Multi-source provenance.
    sourceId: text('source_id').notNull().default(SourceId.MangaDex),
    sourceChapterId: text('source_chapter_id'), // provider-native chapter ID
    // Ordering + publish state (admin reorderable).
    sortOrder: integer('sort_order').notNull().default(0),
    published: integer('published', { mode: 'boolean' }).notNull().default(true),
    downloadAttemptCount: integer('download_attempt_count').notNull().default(0),
    nextAttemptAt: integer('next_attempt_at', { mode: 'timestamp_ms' })
  },
  (table) => [
    index('chapters_manga_id_idx').on(table.mangaId),
    index('chapters_chapter_number_idx').on(table.chapterNumber),
    uniqueIndex('chapters_source_chapter_uniq').on(table.sourceId, table.sourceChapterId),
    index('chapters_source_idx').on(table.mangaId, table.sourceId),
    index('chapters_published_idx').on(table.mangaId, table.published, table.sortOrder),
    // chapters/index.get.ts: WHERE manga_id = ? AND language = ? ORDER BY chapter_number.
    index('chapters_manga_lang_num_idx').on(table.mangaId, table.language, table.chapterNumber),
    index('chapters_pending_admit_idx').on(table.status, table.nextAttemptAt),
    index('chapters_manga_num_idx').on(table.mangaId, table.chapterNumber),
    index('chapters_manga_status_updated_idx').on(table.mangaId, table.status, table.updatedAt),
    index('chapters_manga_pending_admit_idx').on(
      table.mangaId,
      table.status,
      table.nextAttemptAt,
      table.chapterNumber
    )
  ]
)

export const pages = sqliteTable(
  'pages',
  {
    id: text('id').primaryKey(),
    chapterId: text('chapter_id')
      .notNull()
      .references(() => chapters.id, { onDelete: 'cascade' }),
    pageNumber: integer('page_number').notNull(),
    imageUrl: text('image_url').notNull(),
    width: integer('width'),
    height: integer('height'),
    fileSize: integer('file_size'),
    r2Key: text('r2_key'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).$defaultFn(now),
    sourceId: text('source_id').notNull().default(SourceId.MangaDex)
  },
  (table) => [
    index('pages_chapter_id_idx').on(table.chapterId),
    index('pages_page_number_idx').on(table.pageNumber),
    uniqueIndex('pages_chapter_id_page_number_uniq').on(table.chapterId, table.pageNumber)
  ]
)

export const mangaDexSync = sqliteTable(
  'manga_dex_sync',
  {
    id: text('id').primaryKey(),
    mangaId: text('manga_id')
      .notNull()
      .unique()
      .references(() => manga.id, { onDelete: 'cascade' }),
    lastSyncedAt: integer('last_synced_at', { mode: 'timestamp_ms' }),
    syncStatus: text('sync_status').default(SyncStatus.Idle),
    autoSyncEnabled: integer('auto_sync_enabled', { mode: 'boolean' }).default(true),
    lastError: text('last_error'),
    remoteChapterCount: integer('remote_chapter_count'),
    // JSON-encoded string[] of BCP-47-ish codes (subset of Language enum).
    // NULL → use DEFAULT_LANGUAGES. Drives which chapter languages sync mirrors.
    languages: text('languages'),
    // Bounds lazy metadata refresh to at most 1/day/manga in handleSyncChapters.
    lastMetadataRefreshAt: integer('last_metadata_refresh_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).$defaultFn(now),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).$defaultFn(now).$onUpdate(now)
  },
  (table) => [
    index('manga_dex_sync_manga_id_idx').on(table.mangaId),
    index('manga_dex_sync_last_synced_at_idx').on(table.lastSyncedAt),
    index('manga_dex_sync_auto_sync_enabled_idx').on(table.autoSyncEnabled)
  ]
)

// Multi-source junction + sync state. One row per (manga, source) pair.
// Replaces mangaDexSync as the source-of-truth for sync tracking.
// mangaDexSync is kept for backward compat during migration (dropped in a follow-up).
export const mangaSources = sqliteTable(
  'manga_sources',
  {
    id: text('id').primaryKey(),
    mangaId: text('manga_id')
      .notNull()
      .references(() => manga.id, { onDelete: 'cascade' }),

    // --- Identity / linkage ---
    sourceId: text('source_id').notNull(), // 'mangadex' | 'asurascans' | ...
    sourceMangaId: text('source_manga_id').notNull(), // provider-native ID
    sourceUrl: text('source_url'), // deep link (admin UI)

    // Cross-source matching.
    originalTitle: text('original_title'),
    originalLang: text('original_lang'), // 'ja' | 'ko' | 'zh' | null
    matchKey: text('match_key'),

    // Per-locale titles from this source (JSON: { en: "...", ja: "..." }).
    perLocaleTitles: text('per_locale_titles'),

    // Sync priority: 0 = highest, null = disabled.
    syncPriority: integer('sync_priority'),

    // --- Sync state (folded in from mangaDexSync) ---
    autoSyncEnabled: integer('auto_sync_enabled', { mode: 'boolean' }).notNull().default(true),
    syncStatus: text('sync_status').notNull().default(SyncStatus.Idle),
    lastSyncedAt: integer('last_synced_at', { mode: 'timestamp_ms' }),
    lastError: text('last_error'),
    remoteChapterCount: integer('remote_chapter_count'),
    // JSON string[] of language codes. NULL -> use DEFAULT_LANGUAGES.
    languages: text('languages'),
    lastMetadataRefreshAt: integer('last_metadata_refresh_at', { mode: 'timestamp_ms' }),

    createdAt: integer('created_at', { mode: 'timestamp_ms' }).$defaultFn(now),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).$defaultFn(now).$onUpdate(now)
  },
  (table) => [
    uniqueIndex('manga_sources_manga_source_uniq').on(table.mangaId, table.sourceId),
    uniqueIndex('manga_sources_source_manga_uniq').on(table.sourceId, table.sourceMangaId),
    index('manga_sources_match_key_idx').on(table.matchKey, table.originalLang),
    index('manga_sources_sync_due_idx').on(table.autoSyncEnabled, table.syncStatus, table.lastSyncedAt),
    index('manga_sources_sync_priority_idx').on(table.mangaId, table.syncPriority)
  ]
)

// Localized manga metadata. One row per (manga, language).
// `manga.title` / `manga.description` remain the canonical fallback (typically EN).
// alt_titles is a FLAT JSON string array, already language-filtered at insert time,
// so the FTS trigger can concatenate values via json_each without object parsing.
export const mangaTranslations = sqliteTable(
  'manga_translations',
  {
    mangaId: text('manga_id')
      .notNull()
      .references(() => manga.id, { onDelete: 'cascade' }),
    language: text('language').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    altTitles: text('alt_titles'),
    tags: text('tags'),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).$defaultFn(now).$onUpdate(now)
  },
  (table) => [
    primaryKey({ columns: [table.mangaId, table.language] }),
    index('manga_translations_lang_idx').on(table.language)
  ]
)

// Manual FTS5 virtual table + sync triggers. NOT managed by drizzle-kit —
// applied via the 0001_manga_fts migration. Keep statements idempotent (IF NOT EXISTS).
// External-content FTS5 cannot UPDATE/DELETE the virtual table — use the 'delete'
// command then INSERT (https://www.sqlite.org/fts5.html#external_content_tables).
export const mangaFtsSql = [
  `CREATE VIRTUAL TABLE IF NOT EXISTS manga_fts USING fts5(title, description, content='manga', content_rowid='rowid');`,
  `CREATE TRIGGER IF NOT EXISTS manga_ai AFTER INSERT ON manga BEGIN
    INSERT INTO manga_fts(rowid, title, description) VALUES (new.rowid, new.title, coalesce(new.description, ''));
  END;`,
  `CREATE TRIGGER IF NOT EXISTS manga_au AFTER UPDATE ON manga BEGIN
    INSERT INTO manga_fts(manga_fts, rowid, title, description)
      VALUES('delete', old.rowid, old.title, coalesce(old.description, ''));
    INSERT INTO manga_fts(rowid, title, description)
      VALUES(new.rowid, new.title, coalesce(new.description, ''));
  END;`,
  `CREATE TRIGGER IF NOT EXISTS manga_ad AFTER DELETE ON manga BEGIN
    INSERT INTO manga_fts(manga_fts, rowid, title, description)
      VALUES('delete', old.rowid, old.title, coalesce(old.description, ''));
  END;`
] as const

export const mangaFtsStatements = mangaFtsSql.map((statement) => sql.raw(statement))

// Per-language FTS over manga_translations. alt_titles is a JSON string array
// (contract: import/sync flatten MangaDex alt-title objects into per-lang strings);
// the trigger concatenates values for FTS tokenization.
// Table must remain a rowid table (NOT WITHOUT ROWID) — Drizzle's composite
// primaryKey() does not emit WITHOUT ROWID, so this holds by default.
function altTitlesFtsExpr(row: 'new' | 'old'): string {
  return `(CASE WHEN ${row}.alt_titles IS NULL OR ${row}.alt_titles = '[]'
    THEN ''
    ELSE (SELECT group_concat(value, ' ') FROM json_each(${row}.alt_titles))
  END)`
}

export const mangaTranslationsFtsSql = [
  `CREATE VIRTUAL TABLE IF NOT EXISTS manga_translations_fts USING fts5(
    title, description, alt_titles,
    content='manga_translations',
    content_rowid='rowid'
  );`,
  `CREATE TRIGGER IF NOT EXISTS manga_translations_ai AFTER INSERT ON manga_translations BEGIN
    INSERT INTO manga_translations_fts(rowid, title, description, alt_titles)
    VALUES (new.rowid, new.title, coalesce(new.description, ''), ${altTitlesFtsExpr('new')});
  END;`,
  `CREATE TRIGGER IF NOT EXISTS manga_translations_au AFTER UPDATE ON manga_translations BEGIN
    INSERT INTO manga_translations_fts(manga_translations_fts, rowid, title, description, alt_titles)
      VALUES('delete', old.rowid, old.title, coalesce(old.description, ''), ${altTitlesFtsExpr('old')});
    INSERT INTO manga_translations_fts(rowid, title, description, alt_titles)
      VALUES(new.rowid, new.title, coalesce(new.description, ''), ${altTitlesFtsExpr('new')});
  END;`,
  `CREATE TRIGGER IF NOT EXISTS manga_translations_ad AFTER DELETE ON manga_translations BEGIN
    INSERT INTO manga_translations_fts(manga_translations_fts, rowid, title, description, alt_titles)
      VALUES('delete', old.rowid, old.title, coalesce(old.description, ''), ${altTitlesFtsExpr('old')});
  END;`
] as const

export const mangaTranslationsFtsStatements = mangaTranslationsFtsSql.map((statement) => sql.raw(statement))
