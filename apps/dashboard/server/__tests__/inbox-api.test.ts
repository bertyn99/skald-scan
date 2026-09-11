import { AppReportKind, CatalogReportKind } from '@skald-scan/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import adminAppReportDecline from '../api/admin/app-reports/[id]/decline.post'
import adminAppReportResolve from '../api/admin/app-reports/[id]/resolve.post'
import adminAppReportsGet from '../api/admin/app-reports/index.get'
import adminInboxGet from '../api/admin/inbox/index.get'
import adminProposalAccept from '../api/admin/proposals/[id]/accept.post'
import adminProposalDecline from '../api/admin/proposals/[id]/decline.post'
import adminProposalLink from '../api/admin/proposals/[id]/link.post'
import adminProposalsGet from '../api/admin/proposals/index.get'
import adminReportDecline from '../api/admin/reports/[id]/decline.post'
import adminReportResolve from '../api/admin/reports/[id]/resolve.post'
import adminReportsGet from '../api/admin/reports/index.get'
import appReportsGet from '../api/app-reports/index.get'
import appReportsPost from '../api/app-reports/index.post'
import proposalsGet from '../api/proposals/index.get'
import proposalsPost from '../api/proposals/index.post'
import reportsGet from '../api/reports/index.get'
import reportsPost from '../api/reports/index.post'
import {
  acceptCatalogProposal,
  declineAppReport,
  declineCatalogProposal,
  declineCatalogReport,
  getAdminInboxSummary,
  linkCatalogProposal,
  listAdminAppReportsInbox,
  listAdminCatalogProposals,
  listAdminCatalogReports,
  listMyAppReports,
  listMyCatalogProposals,
  listMyCatalogReports,
  resolveAppReport,
  resolveCatalogReport,
  submitAppReport,
  submitCatalogProposal,
  submitCatalogReport
} from '../services/inbox/tickets'
import {
  createAdminEvent,
  createAnonymousEvent,
  createReaderEvent,
  expectThrowWithStatus
} from './fixtures'

vi.mock('../services/inbox/tickets', () => ({
  submitCatalogProposal: vi.fn(),
  listMyCatalogProposals: vi.fn(),
  submitCatalogReport: vi.fn(),
  listMyCatalogReports: vi.fn(),
  submitAppReport: vi.fn(),
  listMyAppReports: vi.fn(),
  listAdminCatalogProposals: vi.fn(),
  listAdminCatalogReports: vi.fn(),
  listAdminAppReportsInbox: vi.fn(),
  getAdminInboxSummary: vi.fn(),
  declineCatalogProposal: vi.fn(),
  linkCatalogProposal: vi.fn(),
  acceptCatalogProposal: vi.fn(),
  declineCatalogReport: vi.fn(),
  resolveCatalogReport: vi.fn(),
  declineAppReport: vi.fn(),
  resolveAppReport: vi.fn(),
  looksLikeHttpUrl: vi.fn()
}))

vi.mock('../utils/inbox-rate-limit', () => ({
  createInboxRateLimitStore: vi.fn(() => ({})),
  assertProposalWriteAllowed: vi.fn(),
  assertReportWriteAllowed: vi.fn(),
  assertAppReportWriteAllowed: vi.fn()
}))

describe('catalog proposal API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('rejects anonymous create', async () => {
    const event = createAnonymousEvent({ body: { title: 'Solo Leveling' } })
    await expectThrowWithStatus(401)(() => proposalsPost(event))
  })

  it('lets a Member create a proposal', async () => {
    vi.mocked(submitCatalogProposal).mockResolvedValue({
      proposal: {
        id: 'p1',
        title: 'Solo Leveling',
        note: null,
        status: 'pending',
        supporterCount: 1,
        linkedMangaId: null,
        linkedMangaTitle: null,
        createdAt: 1
      },
      joined: false,
      catalogMatches: []
    })

    const event = createReaderEvent({
      auth: { userId: 'user-1', role: 'reader' },
      body: { title: 'Solo Leveling' }
    })
    const result = await proposalsPost(event)
    expect(result.joined).toBe(false)
    expect(submitCatalogProposal).toHaveBeenCalled()
  })

  it('rejects a URL as the title', async () => {
    const event = createReaderEvent({
      auth: { userId: 'user-1', role: 'reader' },
      body: { title: 'https://example.com/manga' }
    })
    await expectThrowWithStatus(400)(() => proposalsPost(event))
  })

  it('lists the Member\'s proposals', async () => {
    vi.mocked(listMyCatalogProposals).mockResolvedValue({ proposals: [] })
    const event = createReaderEvent({ auth: { userId: 'user-1', role: 'reader' } })
    await expect(proposalsGet(event)).resolves.toEqual({ proposals: [] })
  })
})

describe('catalog report API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('rejects anonymous create', async () => {
    const event = createAnonymousEvent({
      body: { mangaId: 'm1', kind: CatalogReportKind.BadMetadata }
    })
    await expectThrowWithStatus(401)(() => reportsPost(event))
  })

  it('lets a Member report a Manga', async () => {
    vi.mocked(submitCatalogReport).mockResolvedValue({
      report: {
        id: 'r1',
        mangaId: 'm1',
        mangaTitle: null,
        chapterId: null,
        kind: CatalogReportKind.BadMetadata,
        note: null,
        status: 'pending',
        createdAt: 1
      },
      alreadyReported: false
    })
    const event = createReaderEvent({
      auth: { userId: 'user-1', role: 'reader' },
      body: { mangaId: 'm1', kind: CatalogReportKind.BadMetadata }
    })
    const result = await reportsPost(event)
    expect(result.alreadyReported).toBe(false)
  })

  it('requires a chapter for unreadable-chapter', async () => {
    const event = createReaderEvent({
      auth: { userId: 'user-1', role: 'reader' },
      body: { mangaId: 'm1', kind: CatalogReportKind.UnreadableChapter }
    })
    await expectThrowWithStatus(400)(() => reportsPost(event))
  })

  it('lists the Member\'s reports', async () => {
    vi.mocked(listMyCatalogReports).mockResolvedValue({ reports: [] })
    const event = createReaderEvent({ auth: { userId: 'user-1', role: 'reader' } })
    await expect(reportsGet(event)).resolves.toEqual({ reports: [] })
  })
})

describe('app report API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('rejects anonymous create', async () => {
    const event = createAnonymousEvent({
      body: { kind: AppReportKind.Layout, note: 'Sidebar overlaps the title on a phone', pagePath: '/browse' }
    })
    await expectThrowWithStatus(401)(() => appReportsPost(event))
  })

  it('lets a Member report a reader bug', async () => {
    vi.mocked(submitAppReport).mockResolvedValue({
      report: {
        id: 'a1',
        kind: AppReportKind.Layout,
        note: 'Sidebar overlaps the title on a phone',
        pagePath: '/browse',
        userAgent: null,
        viewport: '390x844',
        status: 'pending',
        createdAt: 1
      },
      alreadyReported: false
    })
    const event = createReaderEvent({
      auth: { userId: 'user-1', role: 'reader' },
      body: {
        kind: AppReportKind.Layout,
        note: 'Sidebar overlaps the title on a phone',
        pagePath: '/browse',
        viewport: '390x844'
      }
    })
    const result = await appReportsPost(event)
    expect(result.alreadyReported).toBe(false)
  })

  it('rejects a remote URL as pagePath', async () => {
    const event = createReaderEvent({
      auth: { userId: 'user-1', role: 'reader' },
      body: {
        kind: AppReportKind.Other,
        note: 'Something broke on this page',
        pagePath: 'https://evil.example/browse'
      }
    })
    await expectThrowWithStatus(400)(() => appReportsPost(event))
  })

  it('lists the Member\'s app reports', async () => {
    vi.mocked(listMyAppReports).mockResolvedValue({ reports: [] })
    const event = createReaderEvent({ auth: { userId: 'user-1', role: 'reader' } })
    await expect(appReportsGet(event)).resolves.toEqual({ reports: [] })
  })
})

describe('admin inbox API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listAdminCatalogProposals).mockResolvedValue({ proposals: [], pendingCount: 0 })
    vi.mocked(listAdminCatalogReports).mockResolvedValue({ reports: [], pendingCount: 0 })
    vi.mocked(listAdminAppReportsInbox).mockResolvedValue({ reports: [], pendingCount: 0 })
    vi.mocked(getAdminInboxSummary).mockResolvedValue({ pendingProposals: 0, pendingReports: 0, pendingAppReports: 0 })
    vi.mocked(declineCatalogProposal).mockResolvedValue({ ok: true })
    vi.mocked(linkCatalogProposal).mockResolvedValue({ ok: true, mangaId: 'm1' })
    vi.mocked(acceptCatalogProposal).mockResolvedValue({ ok: true, mangaId: 'm1' })
    vi.mocked(declineCatalogReport).mockResolvedValue({ ok: true })
    vi.mocked(resolveCatalogReport).mockResolvedValue({ ok: true })
    vi.mocked(declineAppReport).mockResolvedValue({ ok: true })
    vi.mocked(resolveAppReport).mockResolvedValue({ ok: true })
  })

  it('rejects a Member from the inbox', async () => {
    await expectThrowWithStatus(403)(() => adminInboxGet(createReaderEvent()))
    await expectThrowWithStatus(403)(() => adminProposalsGet(createReaderEvent()))
    await expectThrowWithStatus(403)(() => adminReportsGet(createReaderEvent()))
    await expectThrowWithStatus(403)(() => adminAppReportsGet(createReaderEvent()))
  })

  it('rejects anonymous from review actions', async () => {
    await expectThrowWithStatus(401)(() =>
      adminProposalDecline(createAnonymousEvent({ params: { id: 'p1' }, body: {} }))
    )
  })

  it('lets Admin list and review tickets', async () => {
    await expect(adminInboxGet(createAdminEvent())).resolves.toEqual({
      pendingProposals: 0,
      pendingReports: 0,
      pendingAppReports: 0
    })
    await expect(adminProposalsGet(createAdminEvent())).resolves.toEqual({
      proposals: [],
      pendingCount: 0
    })
    await expect(adminReportsGet(createAdminEvent())).resolves.toEqual({
      reports: [],
      pendingCount: 0
    })
    await expect(adminAppReportsGet(createAdminEvent())).resolves.toEqual({
      reports: [],
      pendingCount: 0
    })

    await expect(adminProposalDecline(createAdminEvent({
      params: { id: 'p1' },
      body: { note: 'duplicate' }
    }))).resolves.toEqual({ ok: true })

    await expect(adminProposalLink(createAdminEvent({
      params: { id: 'p1' },
      body: { mangaId: 'm1' }
    }))).resolves.toEqual({ ok: true, mangaId: 'm1' })

    await expect(adminProposalAccept(createAdminEvent({
      params: { id: 'p1' },
      body: { mangaId: 'm1' }
    }))).resolves.toEqual({ ok: true, mangaId: 'm1' })

    await expect(adminReportDecline(createAdminEvent({
      params: { id: 'r1' },
      body: {}
    }))).resolves.toEqual({ ok: true })

    await expect(adminReportResolve(createAdminEvent({
      params: { id: 'r1' },
      body: {}
    }))).resolves.toEqual({ ok: true })

    await expect(adminAppReportDecline(createAdminEvent({
      params: { id: 'a1' },
      body: {}
    }))).resolves.toEqual({ ok: true })

    await expect(adminAppReportResolve(createAdminEvent({
      params: { id: 'a1' },
      body: {}
    }))).resolves.toEqual({ ok: true })
  })

  it('requires mangaId to link or accept', async () => {
    await expectThrowWithStatus(400)(() =>
      adminProposalLink(createAdminEvent({ params: { id: 'p1' }, body: {} }))
    )
    await expectThrowWithStatus(400)(() =>
      adminProposalAccept(createAdminEvent({ params: { id: 'p1' }, body: {} }))
    )
  })
})
