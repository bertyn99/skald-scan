import type {
  AppReportKind,
  AppReportStatus,
  CatalogProposalStatus,
  CatalogReportKind,
  CatalogReportStatus,
  ChapterStatus,
  HomepageSectionDefinition,
  Language,
  MangaStatus,
  SyncStatus
} from './constants';

// GET /api/manga
export interface MangaListResponse {
  manga: MangaListItem[];
  total?: number;
  limit?: number;
  offset?: number;
  resolvedLanguage?: string;
  cursor?: string;
}

export interface MangaGenresResponse {
  genres: string[];
}

export interface MyLibraryResponse {
  manga: MangaListItem[];
  total: number;
  resolvedLanguage?: string;
}

export interface MyLibraryMangaStatusResponse {
  saved: boolean;
}

export interface MangaListItem {
  id: string;
  title: string;
  coverUrl: string | null;
  status: MangaStatus;
  chapterCount: number;
  lastReadChapter?: number;
  updatedAt: number;
  resolvedLanguage?: string;
  languageFallback?: boolean;
  originFormat?: string | null;
  isWebtoon?: boolean;
  suggestedReadingMode?: string | null;
}

export interface DiscoverResponse {
  popular: MangaListItem[];
  rising: MangaListItem[];
  byCategory: Array<{
    category: string;
    facet: 'genre';
    label: string;
    manga: MangaListItem[];
  }>;
  resolvedLanguage: string;
  generatedAt: number;
}

export interface MangaCategoriesResponse {
  categories: Array<{ slug: string; facet: string; label: string }>;
}

export interface EngagementResponse {
  items: Array<{ mangaId: string; likedByMe: boolean }>;
}

export interface LikeStatusResponse {
  liked: boolean;
  likeCount: number;
}

// GET /api/manga/:id
export interface MangaDetailResponse {
  manga: MangaFull;
  chapters: ChapterSummary[];
}

export interface MangaFull {
  id: string;
  title: string;
  author: string | null;
  artist: string | null;
  description: string | null;
  coverUrl: string | null;
  status: MangaStatus;
  tags: string | null;
  mangaDexId: string | null;
  chapterCount: number;
  likeCount?: number;
  originFormat?: string | null;
  isWebtoon?: boolean;
  suggestedReadingMode?: string | null;
  categories?: Array<{ facet: string; category: string }>;
  createdAt: number;
  updatedAt: number;
  resolvedLanguage?: string;
  languageFallback?: boolean;
  // Languages present in manga_translations for this manga.
  availableLanguages?: string[];
  // Optional admin-view payload: all translation rows.
  translations?: MangaTranslationSummary[];
}

export interface MangaTranslationSummary {
  language: string;
  title: string;
  description: string | null;
}

export interface ChapterSummary {
  id: string;
  title: string;
  chapterNumber: number;
  pagesCount: number;
  language: Language;
  status: ChapterStatus;
}

// PUT /api/reading-progress
export interface UpsertProgressRequest {
  mangaId: string;
  chapterId: string;
  lastPageRead: number;
  read: boolean;
  updatedAt?: number;
  scrollPosition?: number;
  deviceLabel?: string;
}

// POST /api/sources/import
export interface ImportMangaRequest {
  sourceId: string
  sourceMangaId: string
  title?: string
  coverUrl?: string | null
  status?: string | null
  languages?: string[]
}

export interface ImportMangaResponse {
  jobId: string
  mangaId: string
  asyncImport: true
}

// GET /api/import/status/:jobId
export interface ImportStatusResponse {
  status: 'queued' | 'processing' | 'completed' | 'failed';
  progress?: { chapters: number; pages: number };
  mangaId?: string;
  error?: string;
}

// Chapter import statistics for UI display
export interface ChapterImportStats {
  importing: number;
  total: number;
  imported: number;
}

// MangaDex sync status info for UI display
export interface MangaSyncInfo {
  status: SyncStatus;
  lastSyncedAt: number | null;
  lastError: string | null;
  // Languages currently mirrored for this manga (NULL config → DEFAULT_LANGUAGES).
  languages?: string[];
}

// PUT /api/manga/:id/languages
export interface SetMangaLanguagesRequest {
  languages: string[];
}

// GET /api/users/me
export interface UserProfileResponse {
  id: string;
  email: string;
  name: string | null;
  role: string;
  preferredLanguage: string | null;
}

// PUT /api/users/me/preferences
export interface UpdatePreferencesRequest {
  language?: string;
}

export type HomeFeaturedSection = {
  type: 'featured'
  id: string
  overline: string
  title: string
  manga: MangaListItem | null
  description: string | null
}

export type HomeContinueSection = {
  type: 'continue_reading'
  id: string
  overline: string
  title: string
}

export type HomeRailSection = {
  type: 'curated_rail' | 'algo_popular' | 'algo_rising'
  id: string
  overline: string
  title: string
  manga: MangaListItem[]
}

export type HomeGenresSection = {
  type: 'algo_genres'
  id: string
  overline: string
  title: string
  rails: DiscoverResponse['byCategory']
}

export type HomeSection =
  | HomeFeaturedSection
  | HomeContinueSection
  | HomeRailSection
  | HomeGenresSection

export interface HomeResponse {
  sections: HomeSection[]
  resolvedLanguage: string
  generatedAt: number
}

export type HomepageAdminManga = {
  id: string
  title: string
  coverUrl: string | null
}

export type HomepageAdminSection = HomepageSectionDefinition & {
  mangaIds: string[]
  manga: HomepageAdminManga[]
}

export interface HomepageAdminResponse {
  sections: HomepageAdminSection[]
}

export interface HomepageAdminPutRequest {
  sections: Array<HomepageSectionDefinition & { mangaIds: string[] }>
}

export type CatalogMatchHint = {
  id: string
  title: string
}

export type CatalogProposalSummary = {
  id: string
  title: string
  note: string | null
  status: CatalogProposalStatus
  supporterCount: number
  linkedMangaId: string | null
  linkedMangaTitle: string | null
  createdAt: number
}

export type SubmitCatalogProposalRequest = {
  title: string
  note?: string
}

export type SubmitCatalogProposalResponse = {
  proposal: CatalogProposalSummary
  joined: boolean
  catalogMatches: CatalogMatchHint[]
}

export type MemberCatalogProposalsResponse = {
  proposals: CatalogProposalSummary[]
}

export type AdminCatalogProposal = CatalogProposalSummary & {
  matchKey: string
  proposedBy: { id: string, name: string | null, email: string }
  adminNote: string | null
  reviewedAt: number | null
}

export type AdminCatalogProposalsResponse = {
  proposals: AdminCatalogProposal[]
  pendingCount: number
}

export type ReviewCatalogProposalRequest = {
  mangaId?: string
  note?: string
}

export type CatalogReportSummary = {
  id: string
  mangaId: string
  mangaTitle: string | null
  chapterId: string | null
  kind: CatalogReportKind
  note: string | null
  status: CatalogReportStatus
  createdAt: number
}

export type SubmitCatalogReportRequest = {
  mangaId: string
  chapterId?: string
  kind: CatalogReportKind
  note?: string
}

export type SubmitCatalogReportResponse = {
  report: CatalogReportSummary
  alreadyReported: boolean
}

export type MemberCatalogReportsResponse = {
  reports: CatalogReportSummary[]
}

export type AdminCatalogReport = CatalogReportSummary & {
  reportedBy: { id: string, name: string | null, email: string }
  adminNote: string | null
  reviewedAt: number | null
}

export type AdminCatalogReportsResponse = {
  reports: AdminCatalogReport[]
  pendingCount: number
}

export type ReviewCatalogReportRequest = {
  note?: string
}

export type AdminInboxSummaryResponse = {
  pendingProposals: number
  pendingReports: number
  pendingAppReports: number
}

export type AppReportSummary = {
  id: string
  kind: AppReportKind
  note: string
  pagePath: string
  userAgent: string | null
  viewport: string | null
  status: AppReportStatus
  createdAt: number
}

export type SubmitAppReportRequest = {
  kind: AppReportKind
  note: string
  pagePath: string
  userAgent?: string
  viewport?: string
}

export type SubmitAppReportResponse = {
  report: AppReportSummary
  alreadyReported: boolean
}

export type MemberAppReportsResponse = {
  reports: AppReportSummary[]
}

export type AdminAppReport = AppReportSummary & {
  reportedBy: { id: string, name: string | null, email: string }
  adminNote: string | null
  reviewedAt: number | null
}

export type AdminAppReportsResponse = {
  reports: AdminAppReport[]
  pendingCount: number
}

export type ReviewAppReportRequest = {
  note?: string
}
