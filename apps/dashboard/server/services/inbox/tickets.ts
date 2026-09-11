import {
  appReports,
  catalogProposals,
  catalogReports,
  AppReportStatus,
  CatalogProposalStatus,
  CatalogReportKind,
  CatalogReportStatus,
  normalizeMatchKey,
  type AppReportKind,
  type AppReportSummary,
  type CatalogMatchHint,
  type CatalogProposalSummary,
  type CatalogReportSummary
} from '@skald-scan/shared'
import { eq } from 'drizzle-orm'
import { createError } from 'h3'

import { findChapterIdInManga } from '../../queries/chapters'
import {
  countPendingAppReports,
  countPendingProposals,
  countPendingReports,
  findAppReportById,
  findPendingAppReportForUser,
  findPendingProposalByMatchKey,
  findPendingReportForUser,
  findProposalById,
  findReportById,
  incrementProposalSupporterCount,
  insertAppReport,
  insertCatalogProposal,
  insertCatalogReport,
  insertProposalSupporter,
  listAdminAppReports,
  listAdminProposals,
  listAdminReports,
  listMemberAppReports,
  listMemberProposals,
  listMemberReports,
  reviewAppReport,
  reviewCatalogProposal,
  reviewCatalogReport
} from '../../queries/inbox'
import { findLiveMangaId, listGuestCatalogMatchesByMatchKey } from '../../queries/manga'
import { assertEngageableManga, catalogLayerFilters } from '../../utils/catalog-visibility'
import type { DrizzleD1Database } from '../../utils/drizzle'

function timestampMs(value: Date | null | undefined): number {
  if (!value) return 0
  return value.getTime()
}

export function looksLikeHttpUrl(value: string): boolean {
  return /https?:\/\//i.test(value) || /^\s*\w+:\/\//.test(value)
}

function toProposalSummary(row: {
  id: string
  title: string
  note: string | null
  status: string
  supporterCount: number
  linkedMangaId: string | null
  linkedMangaTitle?: string | null
  createdAt: Date | null
}): CatalogProposalSummary {
  return {
    id: row.id,
    title: row.title,
    note: row.note,
    status: row.status as CatalogProposalStatus,
    supporterCount: row.supporterCount,
    linkedMangaId: row.linkedMangaId,
    linkedMangaTitle: row.linkedMangaTitle ?? null,
    createdAt: timestampMs(row.createdAt)
  }
}

function toReportSummary(row: {
  id: string
  mangaId: string
  mangaTitle?: string | null
  chapterId: string | null
  kind: string
  note: string | null
  status: string
  createdAt: Date | null
}): CatalogReportSummary {
  return {
    id: row.id,
    mangaId: row.mangaId,
    mangaTitle: row.mangaTitle ?? null,
    chapterId: row.chapterId,
    kind: row.kind as CatalogReportKind,
    note: row.note,
    status: row.status as CatalogReportStatus,
    createdAt: timestampMs(row.createdAt)
  }
}

function toAppReportSummary(row: {
  id: string
  kind: string
  note: string
  pagePath: string
  userAgent: string | null
  viewport: string | null
  status: string
  createdAt: Date | null
}): AppReportSummary {
  return {
    id: row.id,
    kind: row.kind as AppReportKind,
    note: row.note,
    pagePath: row.pagePath,
    userAgent: row.userAgent,
    viewport: row.viewport,
    status: row.status as AppReportStatus,
    createdAt: timestampMs(row.createdAt)
  }
}

async function catalogMatchesForKey(
  db: DrizzleD1Database,
  matchKey: string
): Promise<CatalogMatchHint[]> {
  return listGuestCatalogMatchesByMatchKey(
    db,
    matchKey,
    catalogLayerFilters('guestCatalog')
  )
}

export async function submitCatalogProposal(
  db: DrizzleD1Database,
  userId: string,
  input: { title: string, note?: string }
) {
  if (looksLikeHttpUrl(input.title)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Use the title, not a URL'
    })
  }

  const matchKey = normalizeMatchKey(input.title)
  if (!matchKey) {
    throw createError({
      statusCode: 400,
      statusMessage: 'title is required'
    })
  }

  const existing = await findPendingProposalByMatchKey(db, matchKey)
  if (existing) {
    const added = await insertProposalSupporter(db, existing.id, userId)
    const supporterCount = added
      ? await incrementProposalSupporterCount(db, existing.id)
      : existing.supporterCount
    return {
      proposal: toProposalSummary({ ...existing, supporterCount }),
      joined: added,
      catalogMatches: await catalogMatchesForKey(db, matchKey)
    }
  }

  const id = crypto.randomUUID()
  await insertCatalogProposal(db, {
    id,
    title: input.title,
    note: input.note ?? null,
    matchKey,
    status: CatalogProposalStatus.Pending,
    proposedByUserId: userId,
    supporterCount: 1
  })
  await insertProposalSupporter(db, id, userId)

  return {
    proposal: toProposalSummary({
      id,
      title: input.title,
      note: input.note ?? null,
      status: CatalogProposalStatus.Pending,
      supporterCount: 1,
      linkedMangaId: null,
      linkedMangaTitle: null,
      createdAt: new Date()
    }),
    joined: false,
    catalogMatches: await catalogMatchesForKey(db, matchKey)
  }
}

export async function listMyCatalogProposals(db: DrizzleD1Database, userId: string) {
  const rows = await listMemberProposals(db, userId)
  return { proposals: rows.map(toProposalSummary) }
}

async function requirePendingProposal(db: DrizzleD1Database, proposalId: string) {
  const proposal = await findProposalById(db, proposalId)
  if (!proposal) {
    throw createError({ statusCode: 404, statusMessage: 'Proposal not found' })
  }
  if (proposal.status !== CatalogProposalStatus.Pending) {
    throw createError({ statusCode: 409, statusMessage: 'Proposal is already reviewed' })
  }
  return proposal
}

async function requireLiveManga(db: DrizzleD1Database, mangaId: string) {
  const row = await findLiveMangaId(db, mangaId)
  if (!row) {
    throw createError({ statusCode: 400, statusMessage: 'mangaId was not found' })
  }
  return row
}

export async function declineCatalogProposal(
  db: DrizzleD1Database,
  adminUserId: string,
  proposalId: string,
  note?: string
) {
  await requirePendingProposal(db, proposalId)
  await reviewCatalogProposal(db, proposalId, {
    status: CatalogProposalStatus.Declined,
    adminNote: note ?? null,
    reviewedByUserId: adminUserId,
    reviewedAt: new Date()
  })
  return { ok: true as const }
}

export async function linkCatalogProposal(
  db: DrizzleD1Database,
  adminUserId: string,
  proposalId: string,
  mangaId: string,
  note?: string
) {
  await requirePendingProposal(db, proposalId)
  await requireLiveManga(db, mangaId)
  await reviewCatalogProposal(db, proposalId, {
    status: CatalogProposalStatus.Linked,
    linkedMangaId: mangaId,
    adminNote: note ?? null,
    reviewedByUserId: adminUserId,
    reviewedAt: new Date()
  })
  return { ok: true as const, mangaId }
}

export async function acceptCatalogProposal(
  db: DrizzleD1Database,
  adminUserId: string,
  proposalId: string,
  mangaId: string,
  note?: string
) {
  await requirePendingProposal(db, proposalId)
  await requireLiveManga(db, mangaId)
  await reviewCatalogProposal(db, proposalId, {
    status: CatalogProposalStatus.Accepted,
    linkedMangaId: mangaId,
    adminNote: note ?? null,
    reviewedByUserId: adminUserId,
    reviewedAt: new Date()
  })
  return { ok: true as const, mangaId }
}

export async function listAdminCatalogProposals(
  db: DrizzleD1Database,
  status?: CatalogProposalStatus
) {
  const extraWhere = status ? [eq(catalogProposals.status, status)] : []
  const [proposals, pendingCount] = await Promise.all([
    listAdminProposals(db, extraWhere),
    countPendingProposals(db)
  ])
  return {
    pendingCount,
    proposals: proposals.map(row => ({
      ...toProposalSummary(row),
      matchKey: row.matchKey,
      proposedBy: {
        id: row.proposedByUserId,
        name: row.proposedByName,
        email: row.proposedByEmail
      },
      adminNote: row.adminNote,
      reviewedAt: timestampMs(row.reviewedAt)
    }))
  }
}

export async function submitCatalogReport(
  db: DrizzleD1Database,
  userId: string,
  input: {
    mangaId: string
    chapterId?: string
    kind: CatalogReportKind
    note?: string
  }
) {
  await assertEngageableManga(db, input.mangaId)

  const chapterId = input.chapterId ?? null
  if (input.kind === CatalogReportKind.UnreadableChapter && !chapterId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'chapterId is required for an unreadable chapter'
    })
  }
  if (chapterId) {
    const chapter = await findChapterIdInManga(db, input.mangaId, chapterId)
    if (!chapter) {
      throw createError({ statusCode: 400, statusMessage: 'Chapter does not belong to manga' })
    }
  }

  const existing = await findPendingReportForUser(db, {
    userId,
    mangaId: input.mangaId,
    kind: input.kind,
    chapterId
  })
  if (existing) {
    return {
      report: toReportSummary({ ...existing, mangaTitle: null }),
      alreadyReported: true
    }
  }

  const id = crypto.randomUUID()
  await insertCatalogReport(db, {
    id,
    mangaId: input.mangaId,
    chapterId,
    kind: input.kind,
    note: input.note ?? null,
    status: CatalogReportStatus.Pending,
    reportedByUserId: userId
  })

  return {
    report: toReportSummary({
      id,
      mangaId: input.mangaId,
      mangaTitle: null,
      chapterId,
      kind: input.kind,
      note: input.note ?? null,
      status: CatalogReportStatus.Pending,
      createdAt: new Date()
    }),
    alreadyReported: false
  }
}

export async function listMyCatalogReports(db: DrizzleD1Database, userId: string) {
  const rows = await listMemberReports(db, userId)
  return { reports: rows.map(toReportSummary) }
}

async function requirePendingReport(db: DrizzleD1Database, reportId: string) {
  const report = await findReportById(db, reportId)
  if (!report) {
    throw createError({ statusCode: 404, statusMessage: 'Report not found' })
  }
  if (report.status !== CatalogReportStatus.Pending) {
    throw createError({ statusCode: 409, statusMessage: 'Report is already reviewed' })
  }
  return report
}

export async function declineCatalogReport(
  db: DrizzleD1Database,
  adminUserId: string,
  reportId: string,
  note?: string
) {
  await requirePendingReport(db, reportId)
  await reviewCatalogReport(db, reportId, {
    status: CatalogReportStatus.Declined,
    adminNote: note ?? null,
    reviewedByUserId: adminUserId,
    reviewedAt: new Date()
  })
  return { ok: true as const }
}

export async function resolveCatalogReport(
  db: DrizzleD1Database,
  adminUserId: string,
  reportId: string,
  note?: string
) {
  await requirePendingReport(db, reportId)
  await reviewCatalogReport(db, reportId, {
    status: CatalogReportStatus.Resolved,
    adminNote: note ?? null,
    reviewedByUserId: adminUserId,
    reviewedAt: new Date()
  })
  return { ok: true as const }
}

export async function listAdminCatalogReports(
  db: DrizzleD1Database,
  status?: CatalogReportStatus
) {
  const extraWhere = status ? [eq(catalogReports.status, status)] : []
  const [reports, pendingCount] = await Promise.all([
    listAdminReports(db, extraWhere),
    countPendingReports(db)
  ])
  return {
    pendingCount,
    reports: reports.map(row => ({
      ...toReportSummary(row),
      reportedBy: {
        id: row.reportedByUserId,
        name: row.reportedByName,
        email: row.reportedByEmail
      },
      adminNote: row.adminNote,
      reviewedAt: timestampMs(row.reviewedAt)
    }))
  }
}

export async function getAdminInboxSummary(db: DrizzleD1Database) {
  const [pendingProposals, pendingReports, pendingAppReports] = await Promise.all([
    countPendingProposals(db),
    countPendingReports(db),
    countPendingAppReports(db)
  ])
  return { pendingProposals, pendingReports, pendingAppReports }
}

export async function submitAppReport(
  db: DrizzleD1Database,
  userId: string,
  input: {
    kind: AppReportKind
    note: string
    pagePath: string
    userAgent?: string
    viewport?: string
  }
) {
  const existing = await findPendingAppReportForUser(db, {
    userId,
    kind: input.kind,
    pagePath: input.pagePath
  })
  if (existing) {
    return {
      report: toAppReportSummary(existing),
      alreadyReported: true
    }
  }

  const id = crypto.randomUUID()
  await insertAppReport(db, {
    id,
    kind: input.kind,
    note: input.note,
    pagePath: input.pagePath,
    userAgent: input.userAgent ?? null,
    viewport: input.viewport ?? null,
    status: AppReportStatus.Pending,
    reportedByUserId: userId
  })

  return {
    report: toAppReportSummary({
      id,
      kind: input.kind,
      note: input.note,
      pagePath: input.pagePath,
      userAgent: input.userAgent ?? null,
      viewport: input.viewport ?? null,
      status: AppReportStatus.Pending,
      createdAt: new Date()
    }),
    alreadyReported: false
  }
}

export async function listMyAppReports(db: DrizzleD1Database, userId: string) {
  const rows = await listMemberAppReports(db, userId)
  return { reports: rows.map(toAppReportSummary) }
}

async function requirePendingAppReport(db: DrizzleD1Database, reportId: string) {
  const report = await findAppReportById(db, reportId)
  if (!report) {
    throw createError({ statusCode: 404, statusMessage: 'App report not found' })
  }
  if (report.status !== AppReportStatus.Pending) {
    throw createError({ statusCode: 409, statusMessage: 'Report is already reviewed' })
  }
  return report
}

export async function declineAppReport(
  db: DrizzleD1Database,
  adminUserId: string,
  reportId: string,
  note?: string
) {
  await requirePendingAppReport(db, reportId)
  await reviewAppReport(db, reportId, {
    status: AppReportStatus.Declined,
    adminNote: note ?? null,
    reviewedByUserId: adminUserId,
    reviewedAt: new Date()
  })
  return { ok: true as const }
}

export async function resolveAppReport(
  db: DrizzleD1Database,
  adminUserId: string,
  reportId: string,
  note?: string
) {
  await requirePendingAppReport(db, reportId)
  await reviewAppReport(db, reportId, {
    status: AppReportStatus.Resolved,
    adminNote: note ?? null,
    reviewedByUserId: adminUserId,
    reviewedAt: new Date()
  })
  return { ok: true as const }
}

export async function listAdminAppReportsInbox(
  db: DrizzleD1Database,
  status?: AppReportStatus
) {
  const extraWhere = status ? [eq(appReports.status, status)] : []
  const [reports, pendingCount] = await Promise.all([
    listAdminAppReports(db, extraWhere),
    countPendingAppReports(db)
  ])
  return {
    pendingCount,
    reports: reports.map(row => ({
      ...toAppReportSummary(row),
      reportedBy: {
        id: row.reportedByUserId,
        name: row.reportedByName,
        email: row.reportedByEmail
      },
      adminNote: row.adminNote,
      reviewedAt: timestampMs(row.reviewedAt)
    }))
  }
}
