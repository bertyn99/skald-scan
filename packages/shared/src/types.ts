import type { InferInsertModel, InferSelectModel } from 'drizzle-orm'

import {
  accounts,
  appReports,
  catalogProposals,
  catalogProposalSupporters,
  catalogReports,
  chapters,
  collectionManga,
  collections,
  manga,
  mangaCategories,
  mangaDexSync,
  mangaLikes,
  mangaSources,
  mangaTranslations,
  pages,
  processedJobs,
  homepageSectionItems,
  homepageSections,
  readingPreferences,
  readingProgress,
  sessions,
  users,
  verifications
} from './schema'

export type User = InferSelectModel<typeof users>
export type InsertUser = InferInsertModel<typeof users>

export type Account = InferSelectModel<typeof accounts>
export type InsertAccount = InferInsertModel<typeof accounts>

export type Verification = InferSelectModel<typeof verifications>
export type InsertVerification = InferInsertModel<typeof verifications>

export type Session = InferSelectModel<typeof sessions>
export type InsertSession = InferInsertModel<typeof sessions>

export type Manga = InferSelectModel<typeof manga>
export type InsertManga = InferInsertModel<typeof manga>

export type MangaLike = InferSelectModel<typeof mangaLikes>
export type InsertMangaLike = InferInsertModel<typeof mangaLikes>

export type MangaCategory = InferSelectModel<typeof mangaCategories>
export type InsertMangaCategory = InferInsertModel<typeof mangaCategories>

export type Chapter = InferSelectModel<typeof chapters>
export type InsertChapter = InferInsertModel<typeof chapters>

export type Page = InferSelectModel<typeof pages>
export type InsertPage = InferInsertModel<typeof pages>

export type ReadingProgress = InferSelectModel<typeof readingProgress>
export type InsertReadingProgress = InferInsertModel<typeof readingProgress>

export type Collection = InferSelectModel<typeof collections>
export type InsertCollection = InferInsertModel<typeof collections>

export type CollectionManga = InferSelectModel<typeof collectionManga>
export type InsertCollectionManga = InferInsertModel<typeof collectionManga>

export type MangaDexSync = InferSelectModel<typeof mangaDexSync>
export type InsertMangaDexSync = InferInsertModel<typeof mangaDexSync>

export type MangaTranslation = InferSelectModel<typeof mangaTranslations>
export type InsertMangaTranslation = InferInsertModel<typeof mangaTranslations>

export type MangaSourceEntry = InferSelectModel<typeof mangaSources>
export type InsertMangaSourceEntry = InferInsertModel<typeof mangaSources>

export type ReadingPreference = InferSelectModel<typeof readingPreferences>
export type InsertReadingPreference = InferInsertModel<typeof readingPreferences>

export type HomepageSection = InferSelectModel<typeof homepageSections>
export type InsertHomepageSection = InferInsertModel<typeof homepageSections>

export type HomepageSectionItem = InferSelectModel<typeof homepageSectionItems>
export type InsertHomepageSectionItem = InferInsertModel<typeof homepageSectionItems>

export type CatalogProposal = InferSelectModel<typeof catalogProposals>
export type InsertCatalogProposal = InferInsertModel<typeof catalogProposals>

export type CatalogProposalSupporter = InferSelectModel<typeof catalogProposalSupporters>
export type InsertCatalogProposalSupporter = InferInsertModel<typeof catalogProposalSupporters>

export type CatalogReport = InferSelectModel<typeof catalogReports>
export type InsertCatalogReport = InferInsertModel<typeof catalogReports>

export type AppReport = InferSelectModel<typeof appReports>
export type InsertAppReport = InferInsertModel<typeof appReports>

export type ProcessedJob = InferSelectModel<typeof processedJobs>
export type InsertProcessedJob = InferInsertModel<typeof processedJobs>
