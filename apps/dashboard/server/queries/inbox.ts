import {
  appReports,
  catalogProposals,
  catalogProposalSupporters,
  catalogReports,
  AppReportStatus,
  CatalogProposalStatus,
  CatalogReportStatus,
  manga,
  users,
  type AppReport,
  type CatalogProposal,
  type CatalogReport,
  type InsertAppReport,
  type InsertCatalogProposal,
  type InsertCatalogReport
} from '@skald-scan/shared'
import { and, desc, eq, sql, type SQL } from 'drizzle-orm'

import type { DrizzleD1Database } from '../utils/drizzle'

export type CatalogProposalListRow = Pick<
  CatalogProposal,
  | 'id'
  | 'title'
  | 'note'
  | 'matchKey'
  | 'status'
  | 'proposedByUserId'
  | 'supporterCount'
  | 'linkedMangaId'
  | 'adminNote'
  | 'reviewedAt'
  | 'createdAt'
> & {
  proposedByName: string | null
  proposedByEmail: string
  linkedMangaTitle: string | null
}

export type CatalogReportListRow = Pick<
  CatalogReport,
  | 'id'
  | 'mangaId'
  | 'chapterId'
  | 'kind'
  | 'note'
  | 'status'
  | 'reportedByUserId'
  | 'adminNote'
  | 'reviewedAt'
  | 'createdAt'
> & {
  mangaTitle: string | null
  reportedByName: string | null
  reportedByEmail: string
}

export type AppReportListRow = Pick<
  AppReport,
  | 'id'
  | 'kind'
  | 'note'
  | 'pagePath'
  | 'userAgent'
  | 'viewport'
  | 'status'
  | 'reportedByUserId'
  | 'adminNote'
  | 'reviewedAt'
  | 'createdAt'
> & {
  reportedByName: string | null
  reportedByEmail: string
}

export async function findPendingProposalByMatchKey(
  db: DrizzleD1Database,
  matchKey: string
): Promise<Pick<CatalogProposal, 'id' | 'title' | 'note' | 'status' | 'supporterCount' | 'linkedMangaId' | 'createdAt'> | null> {
  const row = await db.select({
    id: catalogProposals.id,
    title: catalogProposals.title,
    note: catalogProposals.note,
    status: catalogProposals.status,
    supporterCount: catalogProposals.supporterCount,
    linkedMangaId: catalogProposals.linkedMangaId,
    createdAt: catalogProposals.createdAt
  })
    .from(catalogProposals)
    .where(and(
      eq(catalogProposals.matchKey, matchKey),
      eq(catalogProposals.status, CatalogProposalStatus.Pending)
    ))
    .get()
  return row ?? null
}

export async function findProposalById(
  db: DrizzleD1Database,
  proposalId: string
): Promise<Pick<CatalogProposal, 'id' | 'title' | 'status' | 'linkedMangaId'> | null> {
  const row = await db.select({
    id: catalogProposals.id,
    title: catalogProposals.title,
    status: catalogProposals.status,
    linkedMangaId: catalogProposals.linkedMangaId
  })
    .from(catalogProposals)
    .where(eq(catalogProposals.id, proposalId))
    .get()
  return row ?? null
}

export async function insertCatalogProposal(
  db: DrizzleD1Database,
  values: InsertCatalogProposal
): Promise<void> {
  await db.insert(catalogProposals).values(values)
}

export async function findProposalSupporter(
  db: DrizzleD1Database,
  proposalId: string,
  userId: string
): Promise<boolean> {
  const row = await db.select({ userId: catalogProposalSupporters.userId })
    .from(catalogProposalSupporters)
    .where(and(
      eq(catalogProposalSupporters.proposalId, proposalId),
      eq(catalogProposalSupporters.userId, userId)
    ))
    .get()
  return Boolean(row)
}

export async function insertProposalSupporter(
  db: DrizzleD1Database,
  proposalId: string,
  userId: string
): Promise<boolean> {
  if (await findProposalSupporter(db, proposalId, userId)) {
    return false
  }
  await db.insert(catalogProposalSupporters)
    .values({ proposalId, userId })
    .onConflictDoNothing()
  return true
}

export async function incrementProposalSupporterCount(
  db: DrizzleD1Database,
  proposalId: string
): Promise<number> {
  await db.update(catalogProposals)
    .set({
      supporterCount: sql`${catalogProposals.supporterCount} + 1`,
      updatedAt: new Date()
    })
    .where(eq(catalogProposals.id, proposalId))

  const row = await db.select({ supporterCount: catalogProposals.supporterCount })
    .from(catalogProposals)
    .where(eq(catalogProposals.id, proposalId))
    .get()
  return row?.supporterCount ?? 0
}

export async function reviewCatalogProposal(
  db: DrizzleD1Database,
  proposalId: string,
  patch: {
    status: CatalogProposalStatus
    linkedMangaId?: string | null
    adminNote: string | null
    reviewedByUserId: string
    reviewedAt: Date
  }
): Promise<void> {
  await db.update(catalogProposals)
    .set({
      status: patch.status,
      linkedMangaId: patch.linkedMangaId,
      adminNote: patch.adminNote,
      reviewedByUserId: patch.reviewedByUserId,
      reviewedAt: patch.reviewedAt,
      updatedAt: patch.reviewedAt
    })
    .where(eq(catalogProposals.id, proposalId))
}

export type MemberCatalogProposalRow = Pick<
  CatalogProposal,
  'id' | 'title' | 'note' | 'status' | 'supporterCount' | 'linkedMangaId' | 'createdAt'
> & {
  linkedMangaTitle: string | null
}

export async function listMemberProposals(
  db: DrizzleD1Database,
  userId: string
): Promise<MemberCatalogProposalRow[]> {
  return db.select({
    id: catalogProposals.id,
    title: catalogProposals.title,
    note: catalogProposals.note,
    status: catalogProposals.status,
    supporterCount: catalogProposals.supporterCount,
    linkedMangaId: catalogProposals.linkedMangaId,
    linkedMangaTitle: manga.title,
    createdAt: catalogProposals.createdAt
  })
    .from(catalogProposalSupporters)
    .innerJoin(catalogProposals, eq(catalogProposals.id, catalogProposalSupporters.proposalId))
    .leftJoin(manga, eq(manga.id, catalogProposals.linkedMangaId))
    .where(eq(catalogProposalSupporters.userId, userId))
    .orderBy(desc(catalogProposals.createdAt))
    .all()
}

export async function listAdminProposals(
  db: DrizzleD1Database,
  extraWhere: SQL[] = []
): Promise<CatalogProposalListRow[]> {
  return db.select({
    id: catalogProposals.id,
    title: catalogProposals.title,
    note: catalogProposals.note,
    matchKey: catalogProposals.matchKey,
    status: catalogProposals.status,
    proposedByUserId: catalogProposals.proposedByUserId,
    supporterCount: catalogProposals.supporterCount,
    linkedMangaId: catalogProposals.linkedMangaId,
    adminNote: catalogProposals.adminNote,
    reviewedAt: catalogProposals.reviewedAt,
    createdAt: catalogProposals.createdAt,
    proposedByName: users.name,
    proposedByEmail: users.email,
    linkedMangaTitle: manga.title
  })
    .from(catalogProposals)
    .innerJoin(users, eq(users.id, catalogProposals.proposedByUserId))
    .leftJoin(manga, eq(manga.id, catalogProposals.linkedMangaId))
    .where(extraWhere.length > 0 ? and(...extraWhere) : undefined)
    .orderBy(desc(catalogProposals.createdAt))
    .all()
}

export async function countPendingProposals(db: DrizzleD1Database): Promise<number> {
  const row = await db.select({ count: sql<number>`count(*)` })
    .from(catalogProposals)
    .where(eq(catalogProposals.status, CatalogProposalStatus.Pending))
    .get()
  return Number(row?.count) || 0
}

export async function findPendingReportForUser(
  db: DrizzleD1Database,
  input: {
    userId: string
    mangaId: string
    kind: string
    chapterId: string | null
  }
): Promise<Pick<CatalogReport, 'id' | 'mangaId' | 'chapterId' | 'kind' | 'note' | 'status' | 'createdAt'> | null> {
  const filters: SQL[] = [
    eq(catalogReports.reportedByUserId, input.userId),
    eq(catalogReports.mangaId, input.mangaId),
    eq(catalogReports.kind, input.kind),
    eq(catalogReports.status, CatalogReportStatus.Pending)
  ]
  if (input.chapterId) {
    filters.push(eq(catalogReports.chapterId, input.chapterId))
  } else {
    filters.push(sql`${catalogReports.chapterId} is null`)
  }

  const row = await db.select({
    id: catalogReports.id,
    mangaId: catalogReports.mangaId,
    chapterId: catalogReports.chapterId,
    kind: catalogReports.kind,
    note: catalogReports.note,
    status: catalogReports.status,
    createdAt: catalogReports.createdAt
  })
    .from(catalogReports)
    .where(and(...filters))
    .get()
  return row ?? null
}

export async function findReportById(
  db: DrizzleD1Database,
  reportId: string
): Promise<Pick<CatalogReport, 'id' | 'mangaId' | 'status'> | null> {
  const row = await db.select({
    id: catalogReports.id,
    mangaId: catalogReports.mangaId,
    status: catalogReports.status
  })
    .from(catalogReports)
    .where(eq(catalogReports.id, reportId))
    .get()
  return row ?? null
}

export async function insertCatalogReport(
  db: DrizzleD1Database,
  values: InsertCatalogReport
): Promise<void> {
  await db.insert(catalogReports).values(values)
}

export async function reviewCatalogReport(
  db: DrizzleD1Database,
  reportId: string,
  patch: {
    status: CatalogReportStatus
    adminNote: string | null
    reviewedByUserId: string
    reviewedAt: Date
  }
): Promise<void> {
  await db.update(catalogReports)
    .set({
      status: patch.status,
      adminNote: patch.adminNote,
      reviewedByUserId: patch.reviewedByUserId,
      reviewedAt: patch.reviewedAt,
      updatedAt: patch.reviewedAt
    })
    .where(eq(catalogReports.id, reportId))
}

export async function listMemberReports(
  db: DrizzleD1Database,
  userId: string
): Promise<Array<Pick<CatalogReport, 'id' | 'mangaId' | 'chapterId' | 'kind' | 'note' | 'status' | 'createdAt'> & { mangaTitle: string | null }>> {
  return db.select({
    id: catalogReports.id,
    mangaId: catalogReports.mangaId,
    chapterId: catalogReports.chapterId,
    kind: catalogReports.kind,
    note: catalogReports.note,
    status: catalogReports.status,
    createdAt: catalogReports.createdAt,
    mangaTitle: manga.title
  })
    .from(catalogReports)
    .leftJoin(manga, eq(manga.id, catalogReports.mangaId))
    .where(eq(catalogReports.reportedByUserId, userId))
    .orderBy(desc(catalogReports.createdAt))
    .all()
}

export async function listAdminReports(
  db: DrizzleD1Database,
  extraWhere: SQL[] = []
): Promise<CatalogReportListRow[]> {
  return db.select({
    id: catalogReports.id,
    mangaId: catalogReports.mangaId,
    chapterId: catalogReports.chapterId,
    kind: catalogReports.kind,
    note: catalogReports.note,
    status: catalogReports.status,
    reportedByUserId: catalogReports.reportedByUserId,
    adminNote: catalogReports.adminNote,
    reviewedAt: catalogReports.reviewedAt,
    createdAt: catalogReports.createdAt,
    mangaTitle: manga.title,
    reportedByName: users.name,
    reportedByEmail: users.email
  })
    .from(catalogReports)
    .innerJoin(users, eq(users.id, catalogReports.reportedByUserId))
    .leftJoin(manga, eq(manga.id, catalogReports.mangaId))
    .where(extraWhere.length > 0 ? and(...extraWhere) : undefined)
    .orderBy(desc(catalogReports.createdAt))
    .all()
}

export async function countPendingReports(db: DrizzleD1Database): Promise<number> {
  const row = await db.select({ count: sql<number>`count(*)` })
    .from(catalogReports)
    .where(eq(catalogReports.status, CatalogReportStatus.Pending))
    .get()
  return Number(row?.count) || 0
}

export async function findPendingAppReportForUser(
  db: DrizzleD1Database,
  input: { userId: string, kind: string, pagePath: string }
): Promise<Pick<AppReport, 'id' | 'kind' | 'note' | 'pagePath' | 'userAgent' | 'viewport' | 'status' | 'createdAt'> | null> {
  const row = await db.select({
    id: appReports.id,
    kind: appReports.kind,
    note: appReports.note,
    pagePath: appReports.pagePath,
    userAgent: appReports.userAgent,
    viewport: appReports.viewport,
    status: appReports.status,
    createdAt: appReports.createdAt
  })
    .from(appReports)
    .where(and(
      eq(appReports.reportedByUserId, input.userId),
      eq(appReports.kind, input.kind),
      eq(appReports.pagePath, input.pagePath),
      eq(appReports.status, AppReportStatus.Pending)
    ))
    .get()
  return row ?? null
}

export async function findAppReportById(
  db: DrizzleD1Database,
  reportId: string
): Promise<Pick<AppReport, 'id' | 'status'> | null> {
  const row = await db.select({
    id: appReports.id,
    status: appReports.status
  })
    .from(appReports)
    .where(eq(appReports.id, reportId))
    .get()
  return row ?? null
}

export async function insertAppReport(
  db: DrizzleD1Database,
  values: InsertAppReport
): Promise<void> {
  await db.insert(appReports).values(values)
}

export async function reviewAppReport(
  db: DrizzleD1Database,
  reportId: string,
  patch: {
    status: AppReportStatus
    adminNote: string | null
    reviewedByUserId: string
    reviewedAt: Date
  }
): Promise<void> {
  await db.update(appReports)
    .set({
      status: patch.status,
      adminNote: patch.adminNote,
      reviewedByUserId: patch.reviewedByUserId,
      reviewedAt: patch.reviewedAt,
      updatedAt: patch.reviewedAt
    })
    .where(eq(appReports.id, reportId))
}

export async function listMemberAppReports(
  db: DrizzleD1Database,
  userId: string
): Promise<Array<Pick<AppReport, 'id' | 'kind' | 'note' | 'pagePath' | 'userAgent' | 'viewport' | 'status' | 'createdAt'>>> {
  return db.select({
    id: appReports.id,
    kind: appReports.kind,
    note: appReports.note,
    pagePath: appReports.pagePath,
    userAgent: appReports.userAgent,
    viewport: appReports.viewport,
    status: appReports.status,
    createdAt: appReports.createdAt
  })
    .from(appReports)
    .where(eq(appReports.reportedByUserId, userId))
    .orderBy(desc(appReports.createdAt))
    .all()
}

export async function listAdminAppReports(
  db: DrizzleD1Database,
  extraWhere: SQL[] = []
): Promise<AppReportListRow[]> {
  return db.select({
    id: appReports.id,
    kind: appReports.kind,
    note: appReports.note,
    pagePath: appReports.pagePath,
    userAgent: appReports.userAgent,
    viewport: appReports.viewport,
    status: appReports.status,
    reportedByUserId: appReports.reportedByUserId,
    adminNote: appReports.adminNote,
    reviewedAt: appReports.reviewedAt,
    createdAt: appReports.createdAt,
    reportedByName: users.name,
    reportedByEmail: users.email
  })
    .from(appReports)
    .innerJoin(users, eq(users.id, appReports.reportedByUserId))
    .where(extraWhere.length > 0 ? and(...extraWhere) : undefined)
    .orderBy(desc(appReports.createdAt))
    .all()
}

export async function countPendingAppReports(db: DrizzleD1Database): Promise<number> {
  const row = await db.select({ count: sql<number>`count(*)` })
    .from(appReports)
    .where(eq(appReports.status, AppReportStatus.Pending))
    .get()
  return Number(row?.count) || 0
}
